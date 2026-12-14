import { useRef, useState } from "react";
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
  NAVIGATION_TOOLS,
  InfinitySampleResponseSchema,
  infinitySamples,
  matchInfinitySample,
  isExpectedInfinityIntent,
  INFINITY_REQUEST_LIMIT,
  readAssistantCommand,
  resolveAssistantFilters,
  withinAssistantBudget,
  type AssistantCommand,
  type CatalogTool,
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
import {
  InfinityAction,
  InfinityHistory,
  InfinityIntro,
  InfinitySuggestions,
  type AssistantTurn,
} from "@/components/InfinityAssistant";
import { Card, Notice, StatusChip } from "@/components/Pieces";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { WaitlistJoin } from "@/components/WaitlistJoin";
import { N_, tr } from "@/i18n/tr";
import { setLanguage } from "@/i18n/language";
import { api } from "@/lib/api";
import { formatDay, formatMoney, formatPriceRange } from "@/lib/format";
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
type Search = {
  filters: BookingFilters;
  places: Place[];
  mode: "local" | "model";
  tool?: CatalogTool;
  maxPrice?: number;
};

export default function BookingAssistant() {
  const router = useRouter();
  const { i18n } = useTranslation();
  const { clinics, clinic, branch, query, accentOf } = useActiveClinic("booking");
  const me = useSession((session) => session.me);
  const generation = useSession((session) => session.generation);
  const infinity =
    process.env.EXPO_PUBLIC_INFINITY_PREVIEW === "1" && me?.activeRole === "patient";
  // Real (non-demo) patients: rules on the device only, no model call, and only MIS clinics.
  const live = !me?.demo;
  const hasMock = clinics.some((item) => item.source === "mock");
  const submission = useRef(0);
  const [recognition, setRecognition] = useState<"checking" | "model" | "local" | null>(null);
  const [command, setCommand] = useState<AssistantCommand | null>(null);
  const [history, setHistory] = useState<{ generation: number; turns: AssistantTurn[] }>({
    generation,
    turns: [],
  });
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

  const submit = async () => {
    const sequence = ++submission.current;
    const request = infinity ? readAssistantCommand(text) : null;
    const sample = infinity && !live ? matchInfinitySample(text) : undefined;
    let inferenceMode: "local" | "model" = "local";
    if (sample) {
      setRecognition("checking");
      const result = await api("/v1/patient/assistant/infinity-intent", {
        method: "POST",
        body: sample,
        schema: InfinitySampleResponseSchema,
      }).catch(() => null);
      if (submission.current !== sequence) return;
      if (result?.mode === "model" && request && "tool" in request &&
          request.tool === result.intent.tool &&
          isExpectedInfinityIntent(result.intent, infinitySamples[sample.sample].expected)) {
        inferenceMode = "model";
      }
    }
    setRecognition(infinity ? inferenceMode : null);
    setCommand(request?.kind !== "catalog" ? request : null);
    if (request && request.kind !== "unsupported" && request.kind !== "clarify") {
      setHistory((prior) => ({
        generation,
        turns: [...(prior.generation === generation ? prior.turns : []), { request: text.trim(), command: request }].slice(-4),
      }));
    }
    if (request?.kind === "clarify") {
      setQuestion(request.question);
      return;
    }
    if (request && request.kind !== "catalog") {
      setQuestion(null);
      setSearch(null);
      if (request.kind === "language") void setLanguage(request.language).catch(() => setCommand({ kind: "unsupported" }));
      return;
    }
    const catalog =
      infinity && !live ? clinics.filter((item) => item.source === "mock") : clinics;
    const location = resolveBookingPlaces(request?.query ?? text, catalog, clinic?.id, branch?.id);
    const filters = request
      ? resolveAssistantFilters(request, location.names)
      : parseBookingRequest(text, location.names);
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
    const places =
      request?.tool === "search_clinics"
        ? catalog.flatMap((item) => item.branches.map((site) => ({ clinic: item, branch: site })))
        : location.places;
    start({
      filters,
      places,
      mode: inferenceMode,
      ...(request ? { tool: request.tool } : {}),
      ...(request?.maxPrice !== undefined ? { maxPrice: request.maxPrice } : {}),
    });
  };
  const cardIn = (id: string) =>
    Boolean(me?.memberships.some((m) => m.clinicId === id && m.role === "patient"));
  const clear = () => {
    submission.current++;
    setRecognition(null);
    demo.reset();
    setCommand(null);
    setSelection(null);
    setSearch(null);
    setQuestion(null);
    setRetryNotice(undefined);
    setUnavailable(undefined);
  };

  if (selection) {
    return (
      <BookingWizard
        topInset={false}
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
        after={
          <Button
            variant="quiet"
            title={tr("Вернуться к подбору")}
            onPress={() => setSelection(null)}
          />
        }
      />
    );
  }

  return (
    <Screen topInset={false}>
      {infinity ? <InfinityIntro live={live} /> : null}
      <Card>
        <Field
          label={tr("К кому и когда хотите записаться?")}
          placeholder={tr("Кардиолог завтра после 15:00, филиал Центр")}
          autoComplete="off"
          maxLength={INFINITY_REQUEST_LIMIT}
          value={text}
          editable={!demo.isPending}
          onChangeText={(value) => {
            setText(value);
            clear();
          }}
          onSubmitEditing={() => {
            if (text.trim() && (infinity || clinics.length) && recognition !== "checking") void submit();
          }}
        />
        <Button
          title={tr("Найти свободное время")}
          disabled={!text.trim() || (!infinity && !clinics.length) || demo.isPending}
          loading={recognition === "checking"}
          onPress={() => void submit()}
        />
      </Card>
      {infinity && !text.trim() && !search && !command ? (
        <InfinitySuggestions
          onPrompt={(prompt) => {
            clear();
            setText(prompt);
          }}
        />
      ) : null}
      {infinity && command && recognition ? (
        <StatusChip
          label={recognition === "model"
            ? tr("Модель распознала запрос · демо")
            : live
              ? tr("Правила на устройстве · данные из МИС")
              : tr("Локальные правила · демо")}
          tone="info"
        />
      ) : null}
      {infinity && command ? (
        <InfinityAction
          command={command}
          onNavigate={(tool) => {
            if (tool === "open_medical_documents") {
              router.push({ pathname: NAVIGATION_TOOLS[tool], params: { section: "docs" } });
            } else {
              router.push(NAVIGATION_TOOLS[tool]);
            }
          }}
        />
      ) : null}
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
      ) : hasMock && (!infinity || (!text.trim() && !command)) ? (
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
              disabled={demo.isPending}
              onPress={() => {
                clear();
                setText("");
                demo.mutate(id);
              }}
            />
          ))}
        </View>
      ) : null}
      {infinity && history.generation === generation ? (
        <InfinityHistory turns={history.turns} onClear={() => setHistory({ generation, turns: [] })} />
      ) : null}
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
  const { filters, places, tool, maxPrice } = search;
  const enhanced = tool !== undefined;
  const fromMis = places.length > 0 && places.every((item) => item.clinic.source === "mydoc");
  const [browsing, setBrowsing] = useState(
    tool === "search_clinics" || tool === "search_services" || tool === "get_service_price",
  );
  const waitingRange = assistantWaitingRange(filters);
  const [pickedPlace, setPickedPlace] = useState<Place | undefined>(unavailable);
  const [serviceId, setServiceId] = useState(unavailable?.service.id);
  const [doctorId, setDoctorId] = useState(unavailable?.doctor.id);
  const place = pickedPlace ?? (places.length === 1 ? places[0] : undefined);
  const services = useBookingServices(place?.clinic.id ?? null, place?.branch.id ?? null);
  const all = services.data?.services ?? [];
  const matches = all.filter((item) =>
    filters.serviceTerms.every((term) => normalizeCatalogText(item.name).includes(term)) &&
    withinAssistantBudget(item.minCost, maxPrice),
  );
  const service =
    matches.find((item) => item.id === serviceId) ??
    (!browsing && matches.length === 1 && filters.serviceTerms.length ? matches[0] : undefined);
  const doctors = useBookingDoctors(
    place?.clinic.id ?? null,
    place?.branch.id ?? null,
    service && !browsing ? [service.id] : [],
  );
  const foundDoctors = (doctors.data?.doctors ?? []).filter((item) =>
    withinAssistantBudget(item.cost, maxPrice),
  );
  const doctor =
    foundDoctors.find((item) => item.id === doctorId) ??
    (foundDoctors.length === 1 && tool !== "search_doctors" ? foundDoctors[0] : undefined);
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
    enabled: Boolean(place && service && doctor && !browsing),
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
        label={enhanced
          ? search.mode === "model"
            ? tr("Модель распознала запрос · демо")
            : fromMis
              ? tr("Правила на устройстве · данные из МИС")
              : tr("Локальные правила · демо")
          : search.mode === "model" ? tr("Демо · обработано ИИ") : tr("Локальный подбор")}
        tone="info"
      />
      {place ? (
        <AppText variant="caption" tone="muted">
          {place.clinic.name} · {place.branch.shortName ?? place.branch.name}
        </AppText>
      ) : places.length ? (
        <>
          <AppText variant="title3">
            {enhanced ? tr("Выберите клинику и филиал") : tr("Какой филиал проверить?")}
          </AppText>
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
      {place && services.isSuccess && (!service || browsing) ? (
        <>
          <AppText variant="title3">
            {matches.length
              ? tr("Какую услугу проверить?")
              : enhanced
                ? tr("Среди найденных услуг нет подходящей. Проверьте название или ограничение по стоимости.")
                : tr("Уточните название услуги.")}
          </AppText>
          {matches.map((item) => (
            <Button
              key={item.id}
              variant="secondary"
              title={item.name}
              hint={enhanced
                ? item.minCost > 0 || item.maxCost > 0
                  ? formatPriceRange(item.minCost, item.maxCost)
                  : tr("Стоимость уточняйте в клинике")
                : undefined}
              onPress={() => {
                setServiceId(item.id);
                setBrowsing(false);
              }}
            />
          ))}
        </>
      ) : null}
      {service && doctors.isSuccess && !doctor && !browsing ? (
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
              hint={enhanced && item.cost > 0
                ? [item.position, formatMoney(item.cost)].filter(Boolean).join(" · ")
                : item.position ?? undefined}
              onPress={() => setDoctorId(item.id)}
            />
          ))}
        </>
      ) : null}
      {place && service && doctor && !browsing && slots.isSuccess && !slots.isFetching && !error ? (
        <>
          <AppText variant="bodyStrong">
            {service.name} · {doctor.name}
          </AppText>
          {options.length ? (
            <>
              <AppText variant="caption" tone="muted">
                {formatWaitlistConditions(filters.from, filters.to, filters)}
              </AppText>
              {enhanced ? (
                <AppText variant="caption" tone="muted">
                  {tr("Филиал и время будут проверены при подтверждении.")}
                </AppText>
              ) : null}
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
              {enhanced ? (
                <AppText variant="caption" tone="muted">
                  {tr("Окно остаётся доступным другим пациентам до подтверждения. Срок предложения виден во входящих.")}
                </AppText>
              ) : null}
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
