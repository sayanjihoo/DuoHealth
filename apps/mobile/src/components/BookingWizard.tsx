import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Keyboard, Linking, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { usePreventRemove } from "expo-router";
import type {
  Appointment,
  BookingDoctor,
  BookingService,
  Branch,
  BranchStaffResponse,
  Clinic,
  FirstAppointmentBody,
} from "@mydoc/shared";
import { catalogFreshness } from "@mydoc/shared";
import {
  BookingScope,
  newIdempotencyKey,
  useBookingDoctors,
  useBookingServices,
  useBranchSpecialists,
  useCreateAppointment,
  useFirstAppointment,
} from "@/api/patient";
import { isApiError } from "@/lib/api";
import {
  formatDay,
  formatDayLong,
  formatDuration,
  formatMoney,
  formatPriceRange,
} from "@/lib/format";
import { colors, radius, space, touch } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Screen } from "./Screen";
import { Button } from "./Button";
import { Field } from "./Field";
import { ListGroup } from "./ListRow";
import {
  EMPTY_PATIENT,
  NewPatientForm,
  validatePatient,
  type NewPatientDraft,
} from "./NewPatientForm";
import { Card, Chip, InfoRow, Notice } from "./Pieces";
import { SlotPicker } from "./SlotPicker";
import { EmptyState, ErrorState, LoadingState } from "./States";
import { WaitlistJoin } from "./WaitlistJoin";
import { N_, tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

export type BookingSelection = {
  branch: Branch;
  service: BookingService;
  doctor: BookingDoctor;
  day: string;
  time: string;
};

type Step = "branch" | "service" | "doctor" | "time" | "confirm" | "done";
const ORDER: Step[] = ["branch", "service", "doctor", "time", "confirm"];
const TITLES: Record<Step, string> = {
  branch: N_("Выберите филиал"),
  service: N_("Выберите услугу"),
  doctor: N_("Выберите врача"),
  time: N_("Выберите дату и время"),
  confirm: N_("Проверьте запись"),
  done: N_("Вы записаны"),
};
/** MyDoc answers that mean «pick another time» — the wizard goes back to the time step. */
const BACK_TO_TIME = new Set(["SLOT_TAKEN", "NO_WINDOW"]);

/**
 * Booking wizard (ТЗ 4.2): branch → service → doctor → date → time → confirm → saved in the MIS.
 * One-branch clinics skip the branch step. From the home screen to «Записаться» it is 5 taps
 * (AGENTS.md §9.2: ≤ 6). In a clinic without the patient's card (and for a guest) the confirm
 * step also asks for the first-visit form (ТЗ 2.4). Catalog hooks follow <BookingScope>.
 */
type BookingWizardProps = {
  clinic: Clinic;
  initialBranchId: number | null;
  selection?: BookingSelection;
  accent: string | undefined;
  /** The patient already has a card in this clinic: ordinary booking by the card. */
  hasCard: boolean;
  /** Account access to this clinic is available through the current sign-in provider. */
  canLinkCard?: boolean;
  /** Present when the clinic list loaded partially. */
  refreshClinics?: () => void;
  /** Signed-in patient without a card: the login phone is the default WhatsApp number. */
  loginPhoneMasked: string | null;
  onMine: () => void;
  onSelectionUnavailable?: (message: string) => void;
  mineTitle?: string;
  header?: ReactNode;
  intro?: ReactNode;
  after?: ReactNode;
  topInset?: boolean;
  /**
   * Own «Назад» above the step title. Off where the screen has a navigation header: its back
   * arrow already steps back through the wizard.
   */
  inlineBack?: boolean;
};

export function BookingWizard(props: BookingWizardProps) {
  const { clinic, initialBranchId, selection } = props;
  const scope = [
    clinic.id,
    initialBranchId,
    selection?.branch.id,
    selection?.service.id,
    selection?.doctor.id,
    selection?.day,
    selection?.time,
  ].join(":");
  return <BookingFlow key={scope} {...props} />;
}

function BookingFlow({
  clinic,
  initialBranchId,
  selection,
  accent,
  hasCard,
  canLinkCard = true,
  refreshClinics,
  loginPhoneMasked,
  onMine,
  onSelectionUnavailable,
  mineTitle = N_("Мои записи"),
  header,
  intro,
  after,
  topInset = true,
  inlineBack = true,
}: BookingWizardProps) {
  const scope = useContext(BookingScope);
  const initialBranch =
    clinic.branches.find((item) => item.id === initialBranchId) ??
    (clinic.branches.length === 1 ? clinic.branches[0]! : null);
  const [branch, setBranch] = useState<Branch | null>(selection?.branch ?? initialBranch);
  const [service, setService] = useState<BookingService | null>(selection?.service ?? null);
  const [doctor, setDoctor] = useState<BookingDoctor | null>(selection?.doctor ?? null);
  /** Chosen in «Врачи» before the service: the doctor step selects them when MyDoc offers them. */
  const [preferredDoctorId, setPreferredDoctorId] = useState<number | null>(null);
  const [day, setDay] = useState<string | null>(selection?.day ?? null);
  const [time, setTime] = useState<string | null>(selection?.time ?? null);
  const [step, setStep] = useState<Step>(
    selection ? "confirm" : initialBranch ? "service" : "branch",
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [key, setKey] = useState(newIdempotencyKey);
  const [booked, setBooked] = useState<{ appointment: Appointment; linked: boolean } | null>(null);

  const reset = () => {
    setBranch(initialBranch);
    setService(null);
    setDoctor(null);
    setDay(null);
    setTime(null);
    setNotice(null);
    setBooked(null);
    setKey(newIdempotencyKey());
    setStep(initialBranch ? "service" : "branch");
  };

  const back = () => {
    Keyboard.dismiss();
    setNotice(null);
    const i = ORDER.indexOf(step);
    let prev = ORDER[i - 1];
    if (prev === "branch" && clinic.branches.length <= 1) prev = undefined;
    if (prev) setStep(prev);
  };

  const stepIndex = ORDER.indexOf(step) + (clinic.branches.length <= 1 ? 0 : 1);
  const stepCount = clinic.branches.length <= 1 ? ORDER.length - 1 : ORDER.length;
  const canGoBack = step !== "done" && step !== (clinic.branches.length > 1 ? "branch" : "service");
  // Header arrow, browser «Back», Android back button and the iOS swipe go one step back
  // inside the wizard instead of leaving it; from the first step they leave as usual.
  usePreventRemove(canGoBack, () => back());

  return (
    <Screen header={header} topInset={topInset} scrollKey={step}>
      {/* The intro (sign-in, clinic choice) belongs to the start: deeper steps open at their title. */}
      {canGoBack ? null : intro}
      {refreshClinics && step !== "done" ? (
        <Notice
          tone="warning"
          title={tr("Часть клиник временно недоступна")}
          body={tr("Нажмите, чтобы обновить список клиник.")}
          onPress={refreshClinics}
        />
      ) : null}
      {step !== "done" ? (
        <View style={styles.head}>
          {canGoBack && inlineBack ? (
            <Pressable
              onPress={back}
              accessibilityRole="button"
              accessibilityLabel={tr("Назад")}
              hitSlop={12}
              style={styles.backBtn}
            >
              <Ionicons name="arrow-back" size={22} color={colors.primary} />
              <AppText variant="label" tone="primary">
                {tr("Назад")}
              </AppText>
            </Pressable>
          ) : null}
          <StepProgress index={stepIndex} count={stepCount} accent={accent} />
          <AppText variant="caption" tone="muted">
            {tr("Шаг {{stepIndex}} из {{stepCount}}", { stepIndex, stepCount })}
          </AppText>
          <AppText variant="title2" accessibilityRole="header">
            {step === "confirm" && !hasCard && clinic.source === "mydoc"
              ? tr("Выбранное время")
              : tr(TITLES[step])}
          </AppText>
          {step !== "confirm" ? (
            <Breadcrumbs
              items={[
                branch && step !== "branch" ? (branch.shortName ?? branch.name) : null,
                step === "doctor" || step === "time" ? (service?.name ?? null) : null,
                step === "time" ? (doctor?.name ?? null) : null,
              ]}
            />
          ) : null}
        </View>
      ) : null}

      {notice ? <Notice tone="warning" icon="time-outline" title={notice} /> : null}

      {step === "branch" ? (
        <BranchStep
          branches={clinic.branches}
          onPick={(b) => {
            setBranch(b);
            setStep("service");
          }}
        />
      ) : null}

      {step === "service" && branch ? (
        <ServiceStep
          key={`${clinic.id}:${branch.id}`}
          clinicId={clinic.id}
          branchId={branch.id}
          onPick={(s, doctorId = null) => {
            Keyboard.dismiss();
            setService(s);
            setDoctor(null);
            setPreferredDoctorId(doctorId);
            setDay(null);
            setTime(null);
            setStep("doctor");
          }}
        />
      ) : null}

      {step === "doctor" && branch && service ? (
        <DoctorStep
          key={`${clinic.id}:${branch.id}:${service.id}`}
          clinicId={clinic.id}
          branchId={branch.id}
          serviceId={service.id}
          preferredDoctorId={preferredDoctorId}
          onPick={(d) => {
            Keyboard.dismiss();
            setPreferredDoctorId(null);
            setDoctor(d);
            setDay(null);
            setTime(null);
            setStep("time");
          }}
        />
      ) : null}

      {step === "time" && branch && service && doctor ? (
        <SlotPicker
          clinicId={clinic.id}
          branchId={branch.id}
          serviceIds={[service.id]}
          doctorId={doctor.id}
          day={day}
          time={time}
          accent={accent}
          onDay={(d) => {
            if (d === day) return;
            setDay(d);
            setTime(null);
          }}
          onTime={(t) => {
            setTime(t);
            setNotice(null);
            if (t !== time) setKey(newIdempotencyKey());
            setStep("confirm");
          }}
        />
      ) : null}

      {step === "time" && branch && service && doctor && hasCard && scope === "patient" ? (
        <WaitlistJoin
          clinicId={clinic.id}
          branchId={branch.id}
          doctorId={doctor.id}
          serviceIds={[service.id]}
        />
      ) : null}

      {step === "confirm" && branch && service && doctor && day && time ? (
        <ConfirmStep
          clinicId={clinic.id}
          clinicName={clinic.name}
          demo={clinic.source === "mock"}
          readOnly={!hasCard && clinic.source === "mydoc"}
          branch={branch}
          service={service}
          doctor={doctor}
          day={day}
          time={time}
          idempotencyKey={key}
          hasCard={hasCard}
          loginPhoneMasked={canLinkCard ? loginPhoneMasked : null}
          onBooked={(res) => {
            setBooked(res);
            setStep("done");
          }}
          onSlotGone={(message) => {
            if (onSelectionUnavailable) {
              onSelectionUnavailable(message);
              return;
            }
            setNotice(message);
            setTime(null);
            setStep("time");
          }}
        />
      ) : null}

      {step === "done" && booked ? (
        <DoneStep
          appointment={booked.appointment}
          linked={booked.linked}
          firstVisit={!hasCard}
          guest={scope === "guest"}
          canLinkCard={canLinkCard}
          demo={clinic.source === "mock"}
          onMine={onMine}
          mineTitle={mineTitle}
          onAgain={reset}
        />
      ) : null}
      {after}
    </Screen>
  );
}

function Breadcrumbs({ items }: { items: (string | null)[] }) {
  const shown = items.filter((x): x is string => Boolean(x));
  if (!shown.length) return null;
  return (
    <AppText variant="caption" tone="muted">
      {shown.join(" · ")}
    </AppText>
  );
}

function BranchStep({ branches, onPick }: { branches: Branch[]; onPick: (b: Branch) => void }) {
  return (
    <View style={styles.list}>
      {branches.map((b) => (
        <Card key={b.id} onPress={() => onPick(b)} accessibilityLabel={b.shortName ?? b.name}>
          <AppText variant="bodyStrong">{b.shortName ?? b.name}</AppText>
          {b.address ? (
            <AppText variant="caption" tone="muted">
              {b.address}
            </AppText>
          ) : null}
        </Card>
      ))}
    </View>
  );
}

function searchText(value: string): string {
  // i18n-skip: patients often type Cyrillic yo without the diaeresis.
  return value.normalize("NFC").toLowerCase().replaceAll("ё", "е");
}

function catalogSearch(query: string): (label: string) => boolean {
  const terms = searchText(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  return (label) => {
    if (!terms.length) return true;
    const normalized = searchText(label);
    return terms.every((term) => normalized.includes(term));
  };
}

function SearchField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
}) {
  return (
    <Field
      label={label}
      value={value}
      onChangeText={onChange}
      autoCorrect={false}
      autoCapitalize="none"
      returnKeyType="search"
      trailing={
        value ? (
          <Pressable
            onPress={() => onChange("")}
            accessibilityRole="button"
            accessibilityLabel={tr("Очистить поиск")}
            style={styles.clearSearch}
          >
            <Ionicons name="close-circle-outline" size={22} color={colors.primary} />
          </Pressable>
        ) : null
      }
    />
  );
}

function ServiceStep({
  clinicId,
  branchId,
  onPick,
}: {
  clinicId: string;
  branchId: number;
  onPick: (s: BookingService, doctorId?: number | null) => void;
}) {
  const query = useBookingServices(clinicId, branchId);
  const [mode, setMode] = useState<"services" | "doctors">("services");
  const [category, setCategory] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const data = query.data;

  if (awaitingData(query)) return <LoadingState label={tr("Загружаем услуги клиники…")} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!data?.services.length) {
    return (
      <EmptyState
        title={tr("Нет услуг для онлайн-записи")}
        body={tr(
          "В этом филиале сейчас нет услуг со свободным временем. Попробуйте другой филиал или позвоните в клинику.",
        )}
      />
    );
  }

  const matches = catalogSearch(search);
  const activeCategory = data.categories.some((item) => item.id === category) ? category : null;
  const services = data.services.filter(
    (service) =>
      (activeCategory === null || service.categoryId === activeCategory) && matches(service.name),
  );

  const modeSwitch = (
    <View style={styles.chips} accessibilityRole="tablist">
      <Chip
        label={tr("Услуги")}
        selected={mode === "services"}
        onPress={() => setMode("services")}
      />
      <Chip
        label={tr("Врачи и специальности")}
        selected={mode === "doctors"}
        onPress={() => setMode("doctors")}
      />
    </View>
  );

  if (mode === "doctors") {
    return (
      <View style={styles.list}>
        {modeSwitch}
        <SpecialistsView
          clinicId={clinicId}
          branchId={branchId}
          onPick={(serviceId, doctorId) => {
            const picked = data.services.find((item) => item.id === serviceId);
            if (picked) onPick(picked, doctorId);
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.list}>
      {modeSwitch}
      <SearchField label={tr("Поиск услуг")} value={search} onChange={setSearch} />
      {data.categories.length > 1 ? (
        <View style={styles.chips}>
          <Chip
            label={tr("Все")}
            selected={activeCategory === null}
            onPress={() => setCategory(null)}
          />
          {data.categories.map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              selected={activeCategory === c.id}
              onPress={() => setCategory(c.id)}
            />
          ))}
        </View>
      ) : null}
      {services.length ? (
        <ListGroup>
          {services.map((s) => (
            <Pressable
              key={s.id}
              onPress={() => onPick(s)}
              accessibilityRole="button"
              accessibilityLabel={`${s.name}, ${formatPriceRange(s.minCost, s.maxCost)}, ${formatDuration(s.durationMin)}`}
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: colors.primarySoft },
              ]}
            >
              <View style={styles.rowMain}>
                <AppText variant="bodyStrong">{s.name}</AppText>
                <AppText variant="caption" tone="muted">
                  {formatDuration(s.durationMin)}
                </AppText>
              </View>
              <AppText variant="bodyStrong">{formatPriceRange(s.minCost, s.maxCost)}</AppText>
              <Ionicons name="chevron-forward" size={18} color={colors.inkFaint} />
            </Pressable>
          ))}
        </ListGroup>
      ) : (
        <View accessibilityLiveRegion="polite">
          <EmptyState
            title={tr("Услуги не найдены")}
            body={tr("Измените запрос или выберите другую категорию.")}
          />
        </View>
      )}
    </View>
  );
}

function DoctorStep({
  clinicId,
  branchId,
  serviceId,
  preferredDoctorId = null,
  onPick,
}: {
  clinicId: string;
  branchId: number;
  serviceId: number;
  preferredDoctorId?: number | null;
  onPick: (d: BookingDoctor) => void;
}) {
  const query = useBookingDoctors(clinicId, branchId, [serviceId]);
  const [search, setSearch] = useState("");
  const preferred =
    preferredDoctorId === null
      ? null
      : (query.data?.doctors.find((d) => d.id === preferredDoctorId) ?? null);
  useEffect(() => {
    // The doctor chosen in «Врачи» is still offered by MyDoc for this service: go on to the time.
    if (preferred) onPick(preferred);
  }, [preferred, onPick]);
  if (awaitingData(query)) return <LoadingState label={tr("Загружаем врачей…")} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const doctors = query.data?.doctors ?? [];
  if (!doctors.length) {
    return (
      <EmptyState title={tr("Нет врачей с онлайн-записью")} body={tr("Выберите другую услугу.")} />
    );
  }
  const matches = catalogSearch(search);
  const matchingDoctors = doctors.filter((doctor) =>
    matches(`${doctor.name} ${doctor.position ?? ""}`),
  );

  return (
    <View style={styles.list}>
      {doctors.length > 1 || search ? (
        <SearchField
          label={tr("Имя или специальность врача")}
          value={search}
          onChange={setSearch}
        />
      ) : null}
      {matchingDoctors.length ? (
        matchingDoctors.map((d) => (
          <Card
            key={d.id}
            onPress={() => onPick(d)}
            accessibilityLabel={`${d.name}, ${d.position ?? ""}, ${formatMoney(d.cost)}`}
          >
            <View style={styles.doctorTop}>
              <View style={styles.avatar}>
                <AppText variant="bodyStrong" tone="primary">
                  {initials(d.name)}
                </AppText>
              </View>
              <View style={styles.rowMain}>
                <AppText variant="bodyStrong">{d.name}</AppText>
                <AppText variant="caption" tone="muted">
                  {[d.position, d.rating ? `★ ${d.rating.toFixed(1)} (${d.reviewsCount})` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </AppText>
              </View>
              <AppText variant="bodyStrong">{formatMoney(d.cost)}</AppText>
            </View>
          </Card>
        ))
      ) : (
        <View accessibilityLiveRegion="polite">
          <EmptyState title={tr("Врачи не найдены")} body={tr("Измените запрос.")} />
        </View>
      )}
    </View>
  );
}

/**
 * «Врачи и специальности»: who MyDoc offers in this branch, by registered position, and when the
 * gateway read it. A service under a doctor opens the usual time step for that doctor.
 */
function SpecialistsView({
  clinicId,
  branchId,
  onPick,
}: {
  clinicId: string;
  branchId: number;
  onPick: (serviceId: number, doctorId: number) => void;
}) {
  const query = useBranchSpecialists(clinicId, branchId);
  const [search, setSearch] = useState("");
  if (awaitingData(query)) return <LoadingState label={tr("Загружаем врачей филиала…")} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const data = query.data;
  if (!data) return null;
  const matches = catalogSearch(search);
  const groups = data.specialties
    .map((group) => ({
      ...group,
      doctors: group.doctors.filter((d) =>
        matches(`${d.name} ${group.name ?? ""} ${d.services.map((s) => s.name).join(" ")}`),
      ),
    }))
    .filter((group) => group.doctors.length > 0);

  return (
    <View style={styles.list}>
      <CatalogFreshnessNotice data={data} />
      {data.specialties.length ? (
        <SearchField
          label={tr("Врач, специальность или услуга")}
          value={search}
          onChange={setSearch}
        />
      ) : null}
      {groups.length ? (
        groups.map((group) => (
          <View key={group.name ?? "-"} style={styles.list}>
            <AppText variant="title3" accessibilityRole="header">
              {group.name ?? tr("Специальность не указана в МИС")}
            </AppText>
            {group.doctors.map((d) => (
              <Card key={d.id} accessibilityLabel={`${d.name}, ${group.name ?? ""}`}>
                <View style={styles.doctorTop}>
                  <View style={styles.avatar}>
                    <AppText variant="bodyStrong" tone="primary">
                      {initials(d.name)}
                    </AppText>
                  </View>
                  <View style={styles.rowMain}>
                    <AppText variant="bodyStrong">{d.name}</AppText>
                    {d.rating ? (
                      <AppText variant="caption" tone="muted">
                        {`★ ${d.rating.toFixed(1)}`}
                      </AppText>
                    ) : null}
                  </View>
                </View>
                <View style={styles.chips}>
                  {d.services.map((service) => (
                    <Chip
                      key={service.id}
                      label={service.name}
                      sublabel={formatDuration(service.durationMin)}
                      onPress={() => onPick(service.id, d.id)}
                    />
                  ))}
                </View>
              </Card>
            ))}
          </View>
        ))
      ) : (
        <View accessibilityLiveRegion="polite">
          <EmptyState
            title={
              data.specialties.length ? tr("Врачи не найдены") : tr("Нет врачей с онлайн-записью")
            }
            body={
              data.specialties.length
                ? tr("Измените запрос.")
                : tr("В этом филиале сейчас нет врачей для онлайн-записи.")
            }
          />
        </View>
      )}
    </View>
  );
}

/** «Данные MyDoc на 14:05» — the age of the catalog; old or partial data is said to be so. */
function CatalogFreshnessNotice({ data }: { data: BranchStaffResponse }) {
  const f = catalogFreshness(data.fetchedAt);
  const when = f.sameDay ? f.time : `${formatDay(f.day)}, ${f.time}`;
  const title =
    data.source === "mydoc"
      ? tr("Данные MyDoc на {{when}}", { when })
      : tr("Данные демо-МИС на {{when}}", { when });
  if (!data.complete) {
    return (
      <Notice
        tone="warning"
        icon="alert-circle-outline"
        title={title}
        body={tr("Часть врачей не загрузилась. Список может быть неполным, обновите позже.")}
      />
    );
  }
  if (f.stale) {
    return (
      <Notice
        tone="warning"
        icon="time-outline"
        title={title}
        body={tr("Список мог устареть. Свободное время всё равно проверяется в МИС при выборе.")}
      />
    );
  }
  return (
    <AppText variant="caption" tone="muted">
      {title}
    </AppText>
  );
}

function initials(name: string): string {
  const [a, b] = name.split(/\s+/);
  return `${a?.[0] ?? ""}${b?.[0] ?? ""}`.toUpperCase();
}

function ConfirmStep(props: {
  clinicId: string;
  clinicName: string;
  demo: boolean;
  readOnly: boolean;
  branch: Branch;
  service: BookingService;
  doctor: BookingDoctor;
  day: string;
  time: string;
  idempotencyKey: string;
  hasCard: boolean;
  loginPhoneMasked: string | null;
  onBooked: (res: { appointment: Appointment; linked: boolean }) => void;
  onSlotGone: (message: string) => void;
}) {
  const { clinicId, branch, service, doctor, day, time, hasCard } = props;
  const byCard = useCreateAppointment(clinicId, props.idempotencyKey);
  const first = useFirstAppointment(clinicId, props.idempotencyKey);
  const mutation = hasCard ? byCard : first;
  const error = mutation.error;
  const checkingStatus =
    isApiError(error) &&
    (error.fields.bookingStatus === "unknown" ||
      error.code === "NETWORK" ||
      error.code === "TIMEOUT");
  const sentFirstVisit = useRef<FirstAppointmentBody | null>(null);
  const submitting = useRef(false);
  const onSettled = () => {
    submitting.current = false;
  };
  const [draft, setDraft] = useState<NewPatientDraft>(EMPTY_PATIENT);
  const [errors, setErrors] = useState<Partial<Record<keyof NewPatientDraft, string>>>({});
  const [callFailed, setCallFailed] = useState(false);

  const visit = { branchId: branch.id, serviceIds: [service.id], doctorId: doctor.id, day, time };
  const onError = (e: Error) => {
    if (isApiError(e) && BACK_TO_TIME.has(e.code)) props.onSlotGone(e.message);
  };

  const submit = () => {
    if (props.readOnly || submitting.current) return;
    if (hasCard) {
      Keyboard.dismiss();
      submitting.current = true;
      byCard.mutate(visit, {
        onSuccess: (res) => props.onBooked({ appointment: res.appointment, linked: true }),
        onError,
        onSettled,
      });
      return;
    }
    let payload = checkingStatus ? sentFirstVisit.current : null;
    if (!payload) {
      const checked = validatePatient(draft, props.loginPhoneMasked !== null);
      if ("errors" in checked) {
        setErrors(checked.errors);
        return;
      }
      payload = { ...visit, patient: checked.patient };
      sentFirstVisit.current = payload;
    }
    setErrors({});
    Keyboard.dismiss();
    submitting.current = true;
    first.mutate(payload, { onSuccess: props.onBooked, onError, onSettled });
  };

  return (
    <View style={styles.list}>
      <Card>
        <AppText variant="time" style={styles.time}>
          {time}
        </AppText>
        <AppText variant="title3">{formatDayLong(day)}</AppText>
        <View style={styles.summary}>
          <InfoRow
            label={tr("Врач")}
            value={`${doctor.name}${doctor.position ? `, ${doctor.position}` : ""}`}
          />
          <InfoRow label={tr("Услуга")} value={service.name} />
          <InfoRow label={tr("Клиника")} value={props.clinicName} />
          <InfoRow
            label={tr("Филиал")}
            value={[branch.shortName ?? branch.name, branch.address].filter(Boolean).join(", ")}
          />
          <InfoRow
            label={tr("Стоимость")}
            value={formatMoney(doctor.cost || service.cost)}
            strong
          />
        </View>
      </Card>
      {props.readOnly ? (
        <Notice
          title={tr("Запись ещё не оформлена")}
          body={
            branch.phone
              ? tr("Уточните, свободно ли это время, и запишитесь через регистратуру.")
              : tr(
                  "Уточните доступность времени в регистратуре. Номер филиала в каталоге не указан.",
                )
          }
        />
      ) : null}
      {props.readOnly && branch.phone ? (
        <Button
          title={tr("Позвонить в клинику")}
          onPress={() => {
            setCallFailed(false);
            void Linking.openURL(`tel:${branch.phone}`).catch(() => setCallFailed(true));
          }}
        />
      ) : null}
      {props.readOnly && callFailed && branch.phone ? (
        <AppText selectable>{branch.phone}</AppText>
      ) : null}
      {props.readOnly || hasCard || checkingStatus ? null : (
        <Card>
          <AppText variant="title3" accessibilityRole="header">
            {tr("Данные пациента")}
          </AppText>
          <NewPatientForm
            value={draft}
            onChange={setDraft}
            errors={errors}
            loginPhoneMasked={props.loginPhoneMasked}
          />
        </Card>
      )}
      {props.demo ? (
        <Notice
          title={tr("Демо-клиника")}
          body={
            hasCard
              ? tr("Запись сохранится в демо-МИС (заглушка API MyDoc), а не в настоящей клинике.")
              : tr(
                  "Карточка и запись сохранятся в демо-МИС (заглушка API MyDoc), а не в настоящей клинике. Вводите вымышленные данные.",
                )
          }
        />
      ) : null}
      {checkingStatus ? (
        <Notice
          tone="warning"
          title={tr("Статус записи уточняется")}
          body={tr("Проверьте статус, чтобы узнать, сохранилась ли запись.")}
        />
      ) : error && !(isApiError(error) && BACK_TO_TIME.has(error.code)) ? (
        <ErrorState error={error} />
      ) : null}
      {!props.readOnly ? (
        <Button
          title={
            checkingStatus
              ? tr("Проверить статус записи")
              : isApiError(error) && error.retryable
                ? tr("Повторить запись")
                : tr("Записаться")
          }
          loading={mutation.isPending}
          onPress={submit}
        />
      ) : null}
      {!props.readOnly && !props.demo && !checkingStatus ? (
        <AppText variant="caption" tone="muted" style={styles.center}>
          {tr("Клиника пришлёт подтверждение в WhatsApp.")}
        </AppText>
      ) : null}
    </View>
  );
}

function DoneStep({
  appointment: a,
  linked,
  firstVisit,
  guest,
  canLinkCard,
  demo,
  onMine,
  mineTitle,
  onAgain,
}: {
  appointment: Appointment;
  linked: boolean;
  firstVisit: boolean;
  guest: boolean;
  canLinkCard: boolean;
  demo: boolean;
  onMine: () => void;
  mineTitle: string;
  onAgain: () => void;
}) {
  return (
    <View style={styles.list} accessibilityLiveRegion="polite">
      <View style={styles.doneIcon}>
        <Ionicons name="checkmark-circle" size={64} color={colors.success} />
      </View>
      <AppText variant="title2" style={styles.center} accessibilityRole="header">
        {tr("Вы записаны")}
      </AppText>
      <AppText variant="body" tone="muted" style={styles.center}>
        {demo
          ? tr("Запись сохранена в демо-МИС. Врач увидит её в своём расписании.")
          : tr(
              "Запись сохранена в МИС клиники через API MyDoc. Врач увидит её в своём расписании.",
            )}
      </AppText>
      <Card>
        <AppText variant="title3">
          {formatDayLong(a.day)}, {a.timeFrom}
        </AppText>
        <AppText variant="bodyStrong">{a.doctor.name}</AppText>
        <AppText variant="caption" tone="muted">
          {a.services.map((s) => s.name).join(", ")} · {a.place.clinicName}, {a.place.branchName}
        </AppText>
        {a.place.branchAddress ? (
          <AppText variant="caption" tone="muted">
            {a.place.branchAddress}
          </AppText>
        ) : null}
      </Card>
      {guest ? (
        <Notice
          title={tr("Подтверждение придёт в WhatsApp")}
          body={tr(
            "Чтобы видеть записи, переносить их и читать заключения врача, войдите в приложение по номеру телефона.",
          )}
        />
      ) : !canLinkCard ? (
        <Notice
          title={tr("Запись сохранена в клинике")}
          body={tr(
            "Эта запись не отображается в демо-кабинете. Для уточнения или переноса позвоните в регистратуру клиники.",
          )}
        />
      ) : firstVisit && linked ? (
        <Notice
          tone="success"
          icon="link-outline"
          title={tr("Карточка клиники добавлена")}
          body={tr("Клиника теперь в «Мои записи» и в медкарте.")}
        />
      ) : firstVisit ? (
        <Notice
          tone="warning"
          title={tr("Карточка пока не привязана")}
          body={tr(
            "В клинике уже есть карточка с этим ИИН и другим номером телефона. Запись создана; чтобы видеть её в приложении, попросите регистратуру указать в карточке номер, с которым вы входите.",
          )}
        />
      ) : null}
      {canLinkCard ? <Button title={tr(mineTitle)} onPress={onMine} /> : null}
      <Button
        title={tr("Записаться ещё")}
        variant={canLinkCard ? "secondary" : "primary"}
        onPress={onAgain}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  head: { gap: space.xs },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    alignSelf: "flex-start",
    minHeight: 40,
    paddingHorizontal: space.md,
    marginLeft: -space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  progress: { flexDirection: "row", gap: space.xs, marginTop: space.xs },
  progressStep: { flex: 1, height: 4, borderRadius: radius.pill },
  list: { gap: space.md },
  clearSearch: {
    minWidth: touch,
    minHeight: touch,
    alignItems: "center",
    justifyContent: "center",
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: 64,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  rowMain: { flex: 1, gap: space.xxs },
  doctorTop: { flexDirection: "row", alignItems: "center", gap: space.md },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  time: { color: colors.ink },
  summary: { marginTop: space.sm, gap: space.xxs },
  center: { textAlign: "center" },
  doneIcon: { alignItems: "center", paddingTop: space.lg },
});

/** Where the person is in the wizard, at a glance: one segment per step. */
function StepProgress({
  index,
  count,
  accent = colors.primary,
}: {
  index: number;
  count: number;
  accent?: string | undefined;
}) {
  return (
    <View style={styles.progress} accessible={false} importantForAccessibility="no-hide-descendants">
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={[styles.progressStep, { backgroundColor: i < index ? accent : colors.line }]}
        />
      ))}
    </View>
  );
}
