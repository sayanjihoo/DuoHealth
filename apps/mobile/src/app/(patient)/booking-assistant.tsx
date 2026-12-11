import { useState } from "react";
import { View, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  addDaysToMyDocDate,
  BookingExampleResponseSchema,
  filterAssistantStarts,
  assistantWaitingRange,
  bookingDateAllowed,
  bookingPlaceNames,
  resolveBookingPlaces,
  myDocDayTimeToDate,
  normalizeCatalogText,
  parseBookingRequest,
  todayInMyDoc,
  type BookingExampleId,
  type BookingFilters,
  type BookingQuestion,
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
import { formatWaitlistConditions } from "@/lib/waitlist";
import { useSession } from "@/state/session";
import { useActiveClinic } from "@/state/useActiveClinic";
import { space } from "@/theme/tokens";

const EXAMPLE_LABELS = {
  cardiology: N_("Кардиолог в ближайшие семь дней"),
  late: N_("Терапевт после 23:00"),
};
const DAY_BUDGET = 3;

type Place = { clinic: Clinic; branch: Branch };
type Choice = BookingSelection & { clinic: Clinic };
type Search = { filters: BookingFilters; places: Place[]; mode: "local" | "model" };

export default function BookingAssistant() {
  const router = useRouter();
  const { i18n } = useTranslation();
  const { clinics, clinic, branch, query, accentOf } = useActiveClinic("booking");
  const me = useSession((session) => session.me);
  const [text, setText] = useState("");
  const [search, setSearch] = useState<Search | null>(null);
  const [revision, setRevision] = useState(0);
  const [retryNotice, setRetryNotice] = useState<string>();
  const [unavailable, setUnavailable] = useState<Choice>();
  const start = (next: Search) => {
    setRevision((value) => value + 1);
    setSearch(next);
  };
  const [question, setQuestion] = useState<BookingQuestion | "place" | null>(null);
  const [selection, setSelection] = useState<Choice | null>(null);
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
      const matching = allPlaces.filter((place) =>
        bookingPlaceNames(place.branch).includes("Центр"),
      );
      const today = todayInMyDoc();
      start({
        filters: {
          serviceTerms: terms,
          from: today,
          to: addDaysToMyDocDate(today, 6),
          after: intent.after,
          afterExclusive: true,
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
    const location = resolveBookingPlaces(text, clinics, clinic?.id, branch?.id);
    const filters = parseBookingRequest(text, location.names);
    if (typeof filters === "string") {
      setQuestion(filters);
      return;
    }
    if (location.needsClarification) {
      setQuestion("place");
      return;
    }
    setQuestion(null);
    setRetryNotice(undefined);
    setUnavailable(undefined);
    start({ filters, places: location.places, mode: "local" });
  };
  const cardIn = (id: string) =>
    Boolean(me?.memberships.some((m) => m.clinicId === id && m.role === "patient"));
  const clear = () => {
    demo.reset();
    setSelection(null);
    setSearch(null);
    setQuestion(null);
    setRetryNotice(undefined);
    setUnavailable(undefined);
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
          onSelectionUnavailable={(message) => {
            setRetryNotice(message);
            setUnavailable(selection);
            setSelection(null);
          }}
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
                : question === "service"
                  ? tr("К какому специалисту или на какую услугу хотите записаться?")
                  : question === "restriction"
                    ? tr(
                        "Какой вариант вам подходит? Укажите услугу, филиал или дни, которые можно проверить.",
                      )
                    : tr("Уточните название клиники или филиала.")
          }
        />
      ) : null}
      {retryNotice ? (
        <Notice
          tone="warning"
          title={retryNotice}
          body={tr("Поиск повторяется по вашим условиям.")}
        />
      ) : null}
      {demo.error ? <ErrorState error={demo.error} /> : null}
      {search ? (
        <SearchResults
          key={revision}
          search={search}
          unavailable={unavailable}
          hasCard={cardIn}
          onPick={setSelection}
        />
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
  unavailable,
  hasCard,
  onPick,
}: {
  search: Search;
  unavailable: Choice | undefined;
  hasCard: (id: string) => boolean;
  onPick: (selection: Choice) => void;
}) {
  const { filters, places } = search;
  const waitingRange = assistantWaitingRange(filters);
  const [pickedPlace, setPickedPlace] = useState<Place | undefined>(unavailable);
  const [serviceId, setServiceId] = useState(unavailable?.service.id);
  const [doctorId, setDoctorId] = useState(unavailable?.doctor.id);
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
      filters.afterExclusive,
      filters.beforeExclusive,
      filters.excludedWeekdays,
    ],
    queryFn: async () => {
      const read = (date: string) => loadAvailability("/v1/patient", true, { ...params, date });
      const first = await read(waitingRange?.from ?? filters.from);
      const results = filterAssistantStarts(first, filters);
      const days = [...new Set(first.availableDates)]
        .filter((day) => bookingDateAllowed(day, filters) && day !== first.date)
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
  const rejectSameSlot =
    unavailable &&
    place?.clinic.id === unavailable.clinic.id &&
    place.branch.id === unavailable.branch.id &&
    service?.id === unavailable.service.id &&
    doctor?.id === unavailable.doctor.id;
  const options = (slots.data ?? []).filter(
    ({ day, time }) => !rejectSameSlot || day !== unavailable.day || time !== unavailable.time,
  );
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
      (doctor && (awaitingData(slots) || slots.isFetching)) ? (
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
      {place && service && doctor && slots.isSuccess && !slots.isFetching && !error ? (
        <>
          <AppText variant="bodyStrong">
            {service.name} · {doctor.name}
          </AppText>
          {options.length ? (
            <>
              <AppText variant="caption" tone="muted">
                {formatWaitlistConditions(filters.from, filters.to, filters)}
              </AppText>
              {options.map(({ day, time }) => (
                <Button
                  key={`${day}:${time}`}
                  variant="secondary"
                  title={`${formatDay(day)} · ${time}`}
                  onPress={() =>
                    onPick({
                      clinic: place.clinic,
                      branch: place.branch,
                      service,
                      doctor,
                      day,
                      time,
                    })
                  }
                />
              ))}
            </>
          ) : (
            <>
              <Notice
                title={tr("Среди проверенных дат нет подходящего времени")}
                body={tr("Можно изменить запрос или посмотреть другие даты в обычной записи.")}
              />
              {hasCard(place.clinic.id) && waitingRange ? (
                <WaitlistJoin
                  clinicId={place.clinic.id}
                  branchId={place.branch.id}
                  doctorId={doctor.id}
                  serviceIds={[service.id]}
                  dateRange={{ from: filters.from, to: filters.to }}
                  preferences={{
                    excludedWeekdays: filters.excludedWeekdays,
                    after: filters.after,
                    before: filters.before,
                    afterExclusive: filters.afterExclusive,
                    beforeExclusive: filters.beforeExclusive,
                  }}
                  summary={`${service.name} · ${place.branch.shortName ?? place.branch.name}`}
                />
              ) : null}
            </>
          )}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ group: { gap: space.sm } });
