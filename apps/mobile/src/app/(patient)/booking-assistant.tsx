import { useState } from "react";
import { View, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  addDaysToMyDocDate,
  BookingExampleResponseSchema,
  filterAssistantStarts,
  myDocDayTimeToDate,
  normalizeCatalogText,
  parseBookingRequest,
  todayInMyDoc,
  type BookingExampleId,
  type BookingFilters,
  type Branch,
  type Clinic,
} from "@mydoc/shared";
import { loadAvailability, useBookingDoctors, useBookingServices } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { BookingWizard, type BookingSelection } from "@/components/BookingWizard";
import { Button } from "@/components/Button";
import { Field } from "@/components/Field";
import { Card, Notice, StatusChip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { WaitlistJoin } from "@/components/WaitlistJoin";
import { N_, tr } from "@/i18n/tr";
import { api } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { awaitingData } from "@/lib/queryState";
import { useSession } from "@/state/session";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";

const EXAMPLE_LABELS = {
  cardiology: N_("Кардиолог в ближайшие семь дней"),
  late: N_("Терапевт после 23:00"),
};
const DAY_BUDGET = 3;

type Place = { clinic: Clinic; branch: Branch };
type Search = { filters: BookingFilters; places: Place[]; mode: "local" | "model" };

function containsPlace(request: string, name: string) {
  if (!name) return false;
  const text = normalizeCatalogText(request).replace(/[^\p{L}\p{N}]+/gu, " ");
  const term = normalizeCatalogText(name)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return Boolean(term) && ` ${text} `.includes(` ${term} `);
}

function placeNames(branch: Branch) {
  // i18n-skip: these aliases match catalog data in both languages.
  const center = /(?:^|[^\p{L}])(?:центр|орталық)(?!\p{L})/iu.test(branch.shortName ?? branch.name);
  // i18n-skip: catalog aliases are never rendered.
  return [
    branch.name,
    branch.shortName ?? "",
    ...(center ? ["Центр", "Центре", "Орталық", "Орталығында"] : []),
  ];
}

function clinicNames(clinic: Clinic) {
  const quoted = clinic.name.match(/[«"]([^»"]+)[»"]/u)?.[1];
  return quoted ? [clinic.name, quoted] : [clinic.name];
}

export default function BookingAssistant() {
  const router = useRouter();
  const { i18n } = useTranslation();
  const { clinics, clinic, branch, query, accentOf } = useActiveClinic("booking");
  const me = useSession((session) => session.me);
  const [text, setText] = useState("");
  const [search, setSearch] = useState<Search | null>(null);
  const [revision, setRevision] = useState(0);
  const start = (next: Search) => {
    setRevision((value) => value + 1);
    setSearch(next);
  };
  const [question, setQuestion] = useState<"date" | "time" | "place" | null>(null);
  const [selection, setSelection] = useState<(BookingSelection & { clinic: Clinic }) | null>(null);
  const demo = useMutation({
    mutationFn: (example: BookingExampleId) =>
      api("/v1/patient/assistant/booking-example", {
        method: "POST",
        body: { example, locale: i18n.language === "kk" ? "kk" : "ru" },
        schema: BookingExampleResponseSchema,
      }),
    onSuccess: ({ intent, mode }) => {
      const allPlaces = clinics
        .filter((c) => c.source === "mock")
        .flatMap((c) => c.branches.map((b) => ({ clinic: c, branch: b })));
      // i18n-skip: fixed service search terms for the demo catalog.
      const terms = intent.specialty === "cardiology" ? ["кардиолог"] : ["терапевт"];
      // i18n-skip: fixed branch search terms for the demo catalog.
      const matching = allPlaces.filter((place) => placeNames(place.branch).includes("Центр"));
      const today = todayInMyDoc();
      start({
        filters: {
          serviceTerms: terms,
          from: today,
          to: addDaysToMyDocDate(today, 6),
          after: intent.after,
        },
        places: matching.some((place) => place.clinic.id === clinic?.id)
          ? matching.filter((place) => place.clinic.id === clinic?.id)
          : matching.length
            ? matching
            : allPlaces,
        mode,
      });
    },
  });

  const submit = () => {
    const names = clinics.flatMap((c) => [...clinicNames(c), ...c.branches.flatMap(placeNames)]);
    const filters = parseBookingRequest(text, names);
    if (typeof filters === "string") {
      setQuestion(filters);
      return;
    }
    const explicitClinics = clinics.filter((c) =>
      clinicNames(c).some((name) => containsPlace(text, name)),
    );
    const places = (explicitClinics.length ? explicitClinics : clinics).flatMap((c) =>
      c.branches.map((b) => ({ clinic: c, branch: b })),
    );
    const matched = places.filter((place) =>
      placeNames(place.branch).some((name) => containsPlace(text, name)),
    );
    if (
      (/(?:филиал|филиалында)/iu.test(text) && !matched.length) ||
      (/(?:клиник)/iu.test(text) && !explicitClinics.length && !matched.length)
    ) {
      setQuestion("place");
      return;
    }
    const candidates = matched.length
      ? matched
      : explicitClinics.length
        ? places
        : places.filter((place) => place.clinic.id === clinic?.id);
    const preferred = candidates.filter(
      (place) =>
        place.clinic.id === clinic?.id &&
        (!branch || matched.length || place.branch.id === branch.id),
    );
    setQuestion(null);
    start({
      filters,
      places: explicitClinics.length || !preferred.length ? candidates : preferred,
      mode: "local",
    });
  };
  const cardIn = (id: string) =>
    Boolean(me?.memberships.some((m) => m.clinicId === id && m.role === "patient"));
  const clear = () => {
    demo.reset();
    setSelection(null);
    setSearch(null);
    setQuestion(null);
  };

  if (selection) {
    return (
      <Screen topInset={false}>
        <BookingWizard
          clinic={selection.clinic}
          selection={selection}
          initialBranchId={selection.branch.id}
          accent={accentOf(selection.clinic.id)}
          hasCard={cardIn(selection.clinic.id)}
          loginPhoneMasked={me?.phoneMasked ?? null}
          canLinkCard={!(me?.demo && selection.clinic.source === "mydoc")}
          onMine={() => router.dismissTo("/appointments")}
        />
        <Button
          variant="quiet"
          title={tr("Вернуться к подбору")}
          onPress={() => setSelection(null)}
        />
      </Screen>
    );
  }

  return (
    <Screen topInset={false}>
      <Card>
        <Field
          label={tr("К кому и когда хотите записаться?")}
          placeholder={tr("Кардиолог завтра после 15:00, филиал Центр")}
          autoComplete="off"
          maxLength={180}
          value={text}
          editable={!demo.isPending}
          onChangeText={(value) => {
            setText(value);
            clear();
          }}
          onSubmitEditing={() => {
            if (text.trim() && clinics.length) submit();
          }}
        />
        <Button
          title={tr("Найти свободное время")}
          disabled={!text.trim() || !clinics.length || demo.isPending}
          onPress={submit}
        />
      </Card>
      {awaitingData(query) ? <LoadingState /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
      {question ? (
        <Notice
          title={
            question === "date"
              ? tr("Какую дату проверить? Укажите её в формате ГГГГ-ММ-ДД.")
              : question === "time"
                ? tr("Какое время вам подходит? Укажите его в формате ЧЧ:ММ.")
                : tr("Уточните название клиники или филиала.")
          }
        />
      ) : null}
      {demo.error ? <ErrorState error={demo.error} /> : null}
      {search ? (
        <SearchResults key={revision} search={search} hasCard={cardIn} onPick={setSelection} />
      ) : (
        <View style={styles.group}>
          <AppText variant="caption" tone="muted">
            {tr("Демо-запросы")}
          </AppText>
          {(["cardiology", "late"] as const).map((id) => (
            <Button
              key={id}
              variant="secondary"
              title={tr(EXAMPLE_LABELS[id])}
              loading={demo.isPending && demo.variables === id}
              disabled={!clinics.some((item) => item.source === "mock") || demo.isPending}
              onPress={() => {
                clear();
                setText("");
                demo.mutate(id);
              }}
            />
          ))}
        </View>
      )}
      <Button variant="quiet" title={tr("Обычная запись")} onPress={() => router.push("/book")} />
    </Screen>
  );
}

function SearchResults({
  search,
  hasCard,
  onPick,
}: {
  search: Search;
  hasCard: (id: string) => boolean;
  onPick: (selection: BookingSelection & { clinic: Clinic }) => void;
}) {
  const { filters, places } = search;
  const [pickedPlace, setPickedPlace] = useState<Place>();
  const [serviceId, setServiceId] = useState<number>();
  const [doctorId, setDoctorId] = useState<number>();
  const place = pickedPlace ?? (places.length === 1 ? places[0] : undefined);
  const services = useBookingServices(place?.clinic.id ?? null, place?.branch.id ?? null);
  const all = services.data?.services ?? [];
  const matches = all.filter((item) =>
    filters.serviceTerms.every((term) => normalizeCatalogText(item.name).includes(term)),
  );
  const service =
    matches.find((item) => item.id === serviceId) ??
    (matches.length === 1 && filters.serviceTerms.length ? matches[0] : undefined);
  const doctors = useBookingDoctors(
    place?.clinic.id ?? null,
    place?.branch.id ?? null,
    service ? [service.id] : [],
  );
  const foundDoctors = doctors.data?.doctors ?? [];
  const doctor =
    foundDoctors.find((item) => item.id === doctorId) ??
    (foundDoctors.length === 1 ? foundDoctors[0] : undefined);
  const user = useSession((session) => session.me?.userId);
  const params = {
    clinicId: place?.clinic.id ?? null,
    branchId: place?.branch.id ?? null,
    serviceIds: service ? [service.id] : [],
    doctorId: doctor?.id ?? null,
  };
  const slots = useQuery({
    queryKey: [
      "booking-assistant",
      user,
      params,
      filters.from,
      filters.to,
      filters.after,
      filters.before,
    ],
    queryFn: async () => {
      const read = (date: string) => loadAvailability("/v1/patient", true, { ...params, date });
      const first = await read(filters.from);
      const results = filterAssistantStarts(first, filters);
      const days = [...new Set(first.availableDates)]
        .filter((day) => day >= filters.from && day <= filters.to && day !== first.date)
        .sort();
      for (const day of days.slice(0, DAY_BUDGET - 1)) {
        if (results.length >= 4) break;
        results.push(...filterAssistantStarts(await read(day), filters));
      }
      return results
        .filter(({ day, time }) => myDocDayTimeToDate(day, time).getTime() > Date.now())
        .sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time))
        .slice(0, 4);
    },
    enabled: Boolean(place && service && doctor),
    retry: false,
    staleTime: 0,
  });
  const error = services.error ?? doctors.error ?? slots.error;

  return (
    <View style={styles.group}>
      <StatusChip
        label={search.mode === "model" ? tr("Демо · обработано ИИ") : tr("Локальный подбор")}
        tone="info"
      />
      {place ? (
        <AppText variant="caption" tone="muted">
          {place.clinic.name} · {place.branch.shortName ?? place.branch.name}
        </AppText>
      ) : places.length ? (
        <>
          <AppText variant="title3">{tr("Какой филиал проверить?")}</AppText>
          {places.map((item) => (
            <Button
              key={`${item.clinic.id}:${item.branch.id}`}
              variant="secondary"
              title={item.branch.shortName ?? item.branch.name}
              hint={item.clinic.name}
              onPress={() => setPickedPlace(item)}
            />
          ))}
        </>
      ) : (
        <EmptyState title={tr("Нет клиник с онлайн-записью")} />
      )}
      {error ? (
        <ErrorState
          error={error}
          onRetry={() => {
            if (services.error) void services.refetch();
            else if (doctors.error) void doctors.refetch();
            else void slots.refetch();
          }}
        />
      ) : null}
      {(place && awaitingData(services)) ||
      (service && awaitingData(doctors)) ||
      (doctor && awaitingData(slots)) ? (
        <LoadingState />
      ) : null}
      {place && services.isSuccess && !service ? (
        <>
          <AppText variant="title3">
            {matches.length ? tr("Какую услугу проверить?") : tr("Уточните название услуги.")}
          </AppText>
          {matches.map((item) => (
            <Button
              key={item.id}
              variant="secondary"
              title={item.name}
              onPress={() => setServiceId(item.id)}
            />
          ))}
        </>
      ) : null}
      {service && doctors.isSuccess && !doctor ? (
        <>
          <AppText variant="title3">
            {foundDoctors.length
              ? tr("К какому врачу вы хотите попасть?")
              : tr("Нет доступных врачей")}
          </AppText>
          {foundDoctors.map((item) => (
            <Button
              key={item.id}
              variant="secondary"
              title={item.name}
              hint={item.position ?? undefined}
              onPress={() => setDoctorId(item.id)}
            />
          ))}
        </>
      ) : null}
      {place && service && doctor && slots.isSuccess && !error ? (
        <>
          <AppText variant="bodyStrong">
            {service.name} · {doctor.name}
          </AppText>
          {slots.data.length ? (
            slots.data.map(({ day, time }) => (
              <Button
                key={`${day}:${time}`}
                variant="secondary"
                title={`${formatDay(day)} · ${time}`}
                onPress={() =>
                  onPick({ clinic: place.clinic, branch: place.branch, service, doctor, day, time })
                }
              />
            ))
          ) : (
            <>
              <Notice
                title={tr("Среди проверенных дат нет подходящего времени")}
                body={tr("Можно изменить запрос или посмотреть другие даты в обычной записи.")}
              />
              {hasCard(place.clinic.id) ? (
                <>
                  <AppText variant="caption" tone="muted">
                    {tr("Лист ожидания учитывает даты, время предложения может отличаться.")}
                  </AppText>
                  <WaitlistJoin
                    clinicId={place.clinic.id}
                    branchId={place.branch.id}
                    doctorId={doctor.id}
                    serviceIds={[service.id]}
                    dateRange={{ from: filters.from, to: filters.to }}
                  />
                </>
              ) : null}
            </>
          )}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ group: { gap: space.sm } });
