import { useEffect, useRef, useState } from "react";
import { Keyboard, Modal, StyleSheet, View } from "react-native";
import { useLocalSearchParams, usePreventRemove, useRouter } from "expo-router";
import {
  validateProtocolValues,
  type ProtocolTemplate,
  type SaveProtocolBody,
} from "@mydoc/shared";
import {
  useDoctorAppointment,
  useProtocol,
  useSaveProtocol,
  useTemplate,
  useTemplates,
} from "@/api/doctor";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, Notice } from "@/components/Pieces";
import { initialValues, ProtocolForm, type ProtocolValues } from "@/components/ProtocolForm";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { isApiError } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { colors, space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/**
 * ТЗ 5.7–5.9: open an existing protocol template, fill it, save as a draft or as final.
 * Required fields are checked here and again on the server with the same rules.
 */
export default function ProtocolScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ clinicId: string; id: string }>();
  const clinicId = params.clinicId;
  const appointmentId = Number(params.id);
  const appointment = useDoctorAppointment(clinicId, appointmentId);
  const saved = useProtocol(clinicId, appointmentId);
  const templates = useTemplates(clinicId);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const template = useTemplate(clinicId, templateId);
  const save = useSaveProtocol(clinicId, appointmentId);
  const [values, setValues] = useState<ProtocolValues>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadedFor, setLoadedFor] = useState<number | null>(null);
  const submitting = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState<(() => void) | null>(null);
  usePreventRemove(dirty, ({ repeat }) => {
    if (!submitting.current) setDiscard(() => repeat);
  });

  const existing = saved.data?.protocol ?? null;
  // Certificates are issued in «Справки и документы» (ТЗ 5.10), not as the visit's protocol.
  const protocolTemplates = (templates.data?.templates ?? []).filter(
    (t) => t.kind !== "certificate" || t.id === existing?.templateId,
  );
  const a = appointment.data?.appointment;
  const readOnly = a?.actions.protocol === "view";
  // A live MyDoc clinic: MyDoc has no protocol method, so only a DuoHealth draft can be kept.
  const draftOnly = templates.data?.mode === "draft" || existing?.mode === "draft";

  // An existing protocol opens with its template and values.
  useEffect(() => {
    if (existing && templateId === null) setTemplateId(existing.templateId);
  }, [existing, templateId]);

  // Fill values once per template: saved values, otherwise the template's defaults.
  useEffect(() => {
    const t = template.data?.template;
    if (!t || loadedFor === t.id) return;
    setValues(
      existing && existing.templateId === t.id
        ? (existing.values as ProtocolValues)
        : initialValues(t),
    );
    setErrors({});
    setLoadedFor(t.id);
  }, [template.data, existing, loadedFor]);

  const submit = (status: "draft" | "final") => {
    const t = template.data?.template;
    if (!t || readOnly || submitting.current) return;
    const clean = Object.fromEntries(
      Object.entries(values).filter(([, v]) => v !== null && v !== ""),
    );
    const local = validateProtocolValues(t, clean, status);
    setErrors(local);
    if (Object.keys(local).length) return;
    Keyboard.dismiss();
    submitting.current = true;
    save.mutate(
      { templateId: t.id, values: clean as SaveProtocolBody["values"], status },
      {
        onSuccess: () => setDirty(false),
        onSettled: () => {
          submitting.current = false;
        },
        onError: (e) => {
          if (isApiError(e) && e.code === "VALIDATION" && Object.keys(e.fields).length) {
            setErrors(e.fields);
          }
        },
      },
    );
  };

  if (awaitingData(saved) || awaitingData(appointment)) {
    return (
      <Screen topInset={false}>
        <LoadingState />
      </Screen>
    );
  }
  const loadError = saved.error ?? appointment.error ?? templates.error;
  if (loadError) {
    return (
      <Screen topInset={false}>
        <ErrorState
          error={loadError}
          onRetry={() => {
            if (saved.error) void saved.refetch();
            if (appointment.error) void appointment.refetch();
            if (templates.error) void templates.refetch();
          }}
        />
      </Screen>
    );
  }

  const done = save.data?.protocol ?? null;

  return (
    <Screen topInset={false}>
      <Modal
        visible={discard !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setDiscard(null)}
      >
        <View style={styles.overlay}>
          <Card>
            <AppText variant="title3">{tr("Выйти без сохранения протокола?")}</AppText>
            <Button title={tr("Продолжить редактирование")} onPress={() => setDiscard(null)} />
            <Button
              title={tr("Выйти без сохранения")}
              variant="quiet"
              onPress={() => {
                const repeat = discard;
                setDiscard(null);
                setDirty(false);
                repeat?.();
              }}
            />
          </Card>
        </View>
      </Modal>
      {a ? (
        <Card>
          <AppText variant="bodyStrong">{a.patient.name}</AppText>
          <AppText variant="caption" tone="muted">
            {formatDay(a.day, { withWeekday: true })}, {a.timeFrom} ·{" "}
            {a.services.map((s) => s.name).join(", ")}
          </AppText>
        </Card>
      ) : null}

      {templateId === null ? (
        <View style={styles.list}>
          <AppText variant="title3">{tr("Выберите шаблон")}</AppText>
          {awaitingData(templates) ? <LoadingState /> : null}
          {protocolTemplates.length === 0 && templates.data ? (
            <EmptyState title={tr("В клинике нет шаблонов")} />
          ) : null}
          {protocolTemplates.map((t) => (
            <Card key={t.id} onPress={() => setTemplateId(t.id)} accessibilityLabel={t.name}>
              <AppText variant="bodyStrong">{t.name}</AppText>
            </Card>
          ))}
          {templates.data?.mode === "draft" ? (
            <Notice
              tone="warning"
              icon="cloud-offline-outline"
              title={tr("Черновик DuoHealth, не MyDoc")}
              body={tr(
                "В API MyDoc пока нет методов шаблонов и сохранения протокола. Шаблоны — DuoHealth. Протокол сохранится черновиком в DuoHealth на 24 часа, в MyDoc не попадёт, пациенту не виден.",
              )}
            />
          ) : null}
          {templates.data?.mode === "demo" ? (
            <Notice
              title={tr("Шаблоны демо-МИС")}
              body={tr(
                "В API MyDoc нет метода шаблонов. Структура полей та же, что пришлёт MyDoc.",
              )}
            />
          ) : null}
        </View>
      ) : null}

      {templateId !== null && awaitingData(template) ? (
        <LoadingState label={tr("Открываем шаблон…")} />
      ) : null}
      {template.error ? (
        <ErrorState error={template.error} onRetry={() => void template.refetch()} />
      ) : null}

      {template.data && loadedFor === template.data.template.id ? (
        <>
          <View style={styles.head}>
            <AppText variant="title2" accessibilityRole="header">
              {template.data.template.name}
            </AppText>
            {existing ? (
              <AppText variant="caption" tone="muted">
                {existing.status === "final" ? tr("Итоговый протокол") : tr("Черновик")}{" "}
                {tr("· сохранён")}{" "}
                {new Date(existing.updatedAt).toLocaleString("ru-RU", { timeZone: "Asia/Almaty" })}
              </AppText>
            ) : (
              <AppText variant="caption" tone="muted">
                {tr("* — обязательные поля для итогового протокола")}
              </AppText>
            )}
            {!existing && !readOnly ? (
              <Button
                title={tr("Другой шаблон")}
                variant="quiet"
                onPress={() => {
                  const switchTemplate = () => {
                    setTemplateId(null);
                    setLoadedFor(null);
                  };
                  if (dirty) setDiscard(() => switchTemplate);
                  else switchTemplate();
                }}
              />
            ) : null}
          </View>

          <ProtocolForm
            template={template.data.template}
            values={values}
            errors={errors}
            readOnly={readOnly || save.isPending}
            onChange={(id, v) => {
              setDirty(true);
              setValues((prev) => ({ ...prev, [id]: v }));
              if (errors[id]) setErrors((prev) => withoutKey(prev, id));
              save.reset();
            }}
          />

          {Object.keys(errors).length ? (
            <Notice
              tone="danger"
              icon="alert-circle-outline"
              title={tr("Проверьте поля протокола")}
              body={describeErrors(template.data.template, errors)}
            />
          ) : null}
          {save.error && !(isApiError(save.error) && save.error.code === "VALIDATION") ? (
            <ErrorState error={save.error} />
          ) : null}
          {done ? (
            <Notice
              tone="success"
              icon="checkmark-circle-outline"
              title={done.status === "final" ? tr("Протокол сохранён") : tr("Черновик сохранён")}
              body={
                done.mode === "draft"
                  ? tr("Черновик хранится в DuoHealth 24 часа. В MyDoc не отправлен, пациенту не виден.")
                  : done.mode === "demo"
                  ? done.status === "final"
                    ? tr("Сохранён в демо-МИС. Пациент увидит заключение в своей медкарте.")
                    : tr(
                        "Черновик сохранён в демо-МИС. Пациенту он не виден, пока не станет итоговым.",
                      )
                  : tr("Сохранён в МИС клиники.")
              }
            />
          ) : null}

          {!readOnly ? (
            <View style={styles.actions}>
              {draftOnly ? (
                <Notice
                  tone="warning"
                  icon="information-circle-outline"
                  title={tr("Итоговый протокол — только в MyDoc")}
                  body={tr("Станет доступен, когда в API MyDoc появится метод сохранения протокола.")}
                />
              ) : (
                <Button
                  title={tr("Сохранить итоговый протокол")}
                  loading={save.isPending && save.variables?.status === "final"}
                  disabled={save.isPending}
                  onPress={() => submit("final")}
                />
              )}
              {existing?.status !== "final" && done?.status !== "final" ? (
                <Button
                  title={draftOnly ? tr("Сохранить черновик в DuoHealth") : tr("Сохранить черновик")}
                  variant={draftOnly ? "primary" : "secondary"}
                  loading={save.isPending && save.variables?.status === "draft"}
                  disabled={save.isPending}
                  onPress={() => submit("draft")}
                />
              ) : null}
              {done?.status === "final" ? (
                <Button
                  title={tr("К расписанию")}
                  variant="quiet"
                  onPress={() => router.dismissTo("/schedule")}
                />
              ) : null}
            </View>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "center", padding: space.lg, backgroundColor: colors.scrim },
  list: { gap: space.md },
  head: { gap: space.xs },
  actions: { gap: space.sm },
});

function withoutKey(record: Record<string, string>, key: string): Record<string, string> {
  const next = { ...record };
  delete next[key];
  return next;
}

/** «Жалобы: обязательное поле; Температура: нужно число» — so nothing hides in a long form. */
function describeErrors(template: ProtocolTemplate, errors: Record<string, string>): string {
  const labels = new Map(template.sections.flatMap((s) => s.fields.map((f) => [f.id, f.label])));
  return Object.entries(errors)
    .map(([id, message]) => `${labels.get(id) ?? id}: ${message.toLowerCase()}`)
    .join("; ");
}
