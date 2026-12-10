import { useEffect, useState } from "react";
import { Image, Linking, StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import {
  todayInMyDoc,
  validateProtocolValues,
  type DoctorDocument,
  type ProtocolTemplate,
  type SaveProtocolBody,
} from "@mydoc/shared";
import {
  useDoctorAppointment,
  useSaveDocument,
  useTemplate,
  useTemplates,
  useVisitDocuments,
} from "@/api/doctor";
import { newIdempotencyKey } from "@/api/patient";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Card, Notice, SectionTitle, StatusChip } from "@/components/Pieces";
import { initialValues, ProtocolForm, type ProtocolValues } from "@/components/ProtocolForm";
import { Screen } from "@/components/Screen";
import { EmptyState, ErrorState, LoadingState } from "@/components/States";
import { isApiError } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { colors, space } from "@/theme/tokens";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

type Editing = { documentId: number | null; templateId: number | null };

/**
 * ТЗ 5.10: documents of a visit. The doctor fills a certificate from a clinic template, keeps it
 * as a draft or signs it: signing puts the signature and seal PNGs uploaded to the MIS on it,
 * shows it to the patient and locks it.
 */
export default function VisitDocuments() {
  const params = useLocalSearchParams<{ clinicId: string; id: string }>();
  const clinicId = params.clinicId;
  const appointmentId = Number(params.id);
  const appointment = useDoctorAppointment(clinicId, appointmentId);
  const docs = useVisitDocuments(clinicId, appointmentId);
  const [editing, setEditing] = useState<Editing | null>(null);

  const a = appointment.data?.appointment;
  const canEdit = a?.actions.documents === "edit";

  if (awaitingData(docs) || awaitingData(appointment)) {
    return (
      <Screen topInset={false}>
        <LoadingState />
      </Screen>
    );
  }
  const loadError = docs.error ?? appointment.error;
  if (loadError || !docs.data) {
    return (
      <Screen topInset={false}>
        <ErrorState error={loadError} onRetry={() => void docs.refetch()} />
      </Screen>
    );
  }

  const data = docs.data;
  const header = a ? (
    <Card>
      <AppText variant="bodyStrong">{a.patient.name}</AppText>
      <AppText variant="caption" tone="muted">
        {formatDay(a.day, { withWeekday: true })}, {a.timeFrom} ·{" "}
        {a.services.map((s) => s.name).join(", ")}
      </AppText>
    </Card>
  ) : null;

  if (editing) {
    const existing = data.documents.find((d) => d.id === editing.documentId) ?? null;
    return (
      <Screen topInset={false}>
        {header}
        <DocumentEditor
          clinicId={clinicId}
          appointmentId={appointmentId}
          existing={existing}
          initialTemplateId={existing?.templateId ?? editing.templateId}
          signature={data.signature}
          onClose={() => setEditing(null)}
        />
      </Screen>
    );
  }

  return (
    <Screen topInset={false} refreshing={docs.isRefetching} onRefresh={() => void docs.refetch()}>
      {header}

      <SectionTitle>{tr("Документы приёма")}</SectionTitle>
      {data.documents.length === 0 ? (
        <EmptyState
          title={tr("Документов пока нет")}
          body={canEdit ? tr("Создайте справку по шаблону клиники.") : undefined}
        />
      ) : (
        data.documents.map((d) => (
          <DocumentCard
            key={d.id}
            doc={d}
            onEdit={
              canEdit && d.status === "draft"
                ? () => setEditing({ documentId: d.id, templateId: d.templateId })
                : null
            }
          />
        ))
      )}

      {canEdit ? (
        <Button
          title={tr("Новая справка")}
          onPress={() => setEditing({ documentId: null, templateId: null })}
        />
      ) : null}

      <SignaturePreview signature={data.signature} />

      {data.mode === "demo" ? (
        <Notice
          title={tr("Документы демо-МИС")}
          body={tr(
            "В API MyDoc нет методов документов. Подпись и печать — демо-PNG, как будто загруженные в МИС; формат метода — в предложении API.",
          )}
        />
      ) : null}
    </Screen>
  );
}

function DocumentCard({ doc, onEdit }: { doc: DoctorDocument; onEdit: (() => void) | null }) {
  const signed = doc.status === "signed";
  const when = new Date(doc.signedAt ?? doc.updatedAt).toLocaleString("ru-RU", {
    timeZone: "Asia/Almaty",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <Card accessibilityLabel={doc.title}>
      <View style={styles.between}>
        <AppText variant="bodyStrong" style={styles.flex}>
          {doc.title}
        </AppText>
        <StatusChip
          label={signed ? tr("Подписан") : tr("Черновик")}
          tone={signed ? "success" : "warning"}
        />
      </View>
      <AppText variant="caption" tone="muted">
        {signed
          ? tr("Подписан {{when}} · виден пациенту", { when })
          : tr("Сохранён {{when}} · пациенту не виден", { when })}
      </AppText>
      <View style={styles.row}>
        {doc.url ? (
          <Button
            title={tr("Открыть")}
            variant="secondary"
            onPress={() => void Linking.openURL(doc.url!)}
          />
        ) : null}
        {onEdit ? <Button title={tr("Изменить")} variant="quiet" onPress={onEdit} /> : null}
      </View>
    </Card>
  );
}

function SignaturePreview({
  signature,
}: {
  signature: { signatureUrl: string | null; stampUrl: string | null };
}) {
  const ready = Boolean(signature.signatureUrl && signature.stampUrl);
  return (
    <Card>
      <AppText variant="bodyStrong">{tr("Подпись и печать")}</AppText>
      <AppText variant="caption" tone="muted">
        {ready
          ? tr("PNG из МИС: ставятся на документ при подписании.")
          : tr("Не загружены в МИС — подписать документ нельзя. Загрузите PNG в десктопе MyDoc.")}
      </AppText>
      {ready ? (
        <View style={styles.seal}>
          <Image
            source={{ uri: signature.signatureUrl! }}
            style={styles.signature}
            resizeMode="contain"
            accessibilityLabel={tr("Подпись врача")}
          />
          <Image
            source={{ uri: signature.stampUrl! }}
            style={styles.stamp}
            resizeMode="contain"
            accessibilityLabel={tr("Печать клиники")}
          />
        </View>
      ) : null}
    </Card>
  );
}

function DocumentEditor({
  clinicId,
  appointmentId,
  existing,
  initialTemplateId,
  signature,
  onClose,
}: {
  clinicId: string;
  appointmentId: number;
  existing: DoctorDocument | null;
  initialTemplateId: number | null;
  signature: { signatureUrl: string | null; stampUrl: string | null };
  onClose: () => void;
}) {
  const templates = useTemplates(clinicId);
  const [templateId, setTemplateId] = useState<number | null>(initialTemplateId);
  const template = useTemplate(clinicId, templateId);
  const save = useSaveDocument(clinicId, appointmentId);
  const [clientRef] = useState(newIdempotencyKey);
  const [values, setValues] = useState<ProtocolValues>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadedFor, setLoadedFor] = useState<number | null>(null);
  // After the first save the form edits the created draft, not a new document.
  const [documentId, setDocumentId] = useState<number | null>(existing?.id ?? null);

  const documentTemplates = (templates.data?.templates ?? []).filter(
    (t) => t.kind === "certificate",
  );

  // One certificate template: open it right away.
  useEffect(() => {
    if (templateId === null && documentTemplates.length === 1) {
      setTemplateId(documentTemplates[0]!.id);
    }
  }, [templateId, documentTemplates]);

  useEffect(() => {
    const t = template.data?.template;
    if (!t || loadedFor === t.id) return;
    setValues(existing ? (existing.values as ProtocolValues) : withToday(t, initialValues(t)));
    setErrors({});
    setLoadedFor(t.id);
  }, [template.data, existing, loadedFor]);

  const done = save.data?.document ?? null;
  const signed = done?.status === "signed";
  const canSign = Boolean(signature.signatureUrl && signature.stampUrl);

  const submit = (status: "draft" | "signed") => {
    const t = template.data?.template;
    if (!t) return;
    const clean = Object.fromEntries(
      Object.entries(values).filter(([, v]) => v !== null && v !== ""),
    ) as SaveProtocolBody["values"];
    const local = validateProtocolValues(t, clean, status === "signed" ? "final" : "draft");
    setErrors(local);
    if (Object.keys(local).length) return;
    const onError = (e: unknown) => {
      if (isApiError(e) && e.code === "VALIDATION" && Object.keys(e.fields).length) {
        setErrors(e.fields);
      }
    };
    const onSuccess = (r: { document: DoctorDocument }) => setDocumentId(r.document.id);
    if (documentId === null) {
      save.mutate(
        { id: null, body: { templateId: t.id, values: clean, status, clientRef } },
        { onError, onSuccess },
      );
    } else {
      save.mutate({ id: documentId, body: { values: clean, status } }, { onError, onSuccess });
    }
  };

  if (templateId === null) {
    return (
      <View style={styles.list}>
        <AppText variant="title3">{tr("Выберите шаблон документа")}</AppText>
        {awaitingData(templates) ? <LoadingState /> : null}
        {templates.error ? <ErrorState error={templates.error} /> : null}
        {templates.data && documentTemplates.length === 0 ? (
          <EmptyState title={tr("В клинике нет шаблонов документов")} />
        ) : null}
        {documentTemplates.map((t) => (
          <Card key={t.id} onPress={() => setTemplateId(t.id)} accessibilityLabel={t.name}>
            <AppText variant="bodyStrong">{t.name}</AppText>
          </Card>
        ))}
        <Button title={tr("К документам приёма")} variant="quiet" onPress={onClose} />
      </View>
    );
  }

  if (awaitingData(template) || !template.data || loadedFor !== template.data.template.id) {
    return template.error ? (
      <ErrorState error={template.error} />
    ) : (
      <LoadingState label={tr("Открываем шаблон…")} />
    );
  }

  const t = template.data.template;
  return (
    <>
      <View style={styles.head}>
        <AppText variant="title2" accessibilityRole="header">
          {t.name}
        </AppText>
        <AppText variant="caption" tone="muted">
          {tr("* — обязательные поля для подписи")}
        </AppText>
      </View>

      <ProtocolForm
        template={t}
        values={values}
        errors={errors}
        readOnly={signed}
        onChange={(id, v) => {
          setValues((prev) => ({ ...prev, [id]: v }));
          if (errors[id]) setErrors((prev) => withoutKey(prev, id));
          save.reset();
        }}
      />

      {Object.keys(errors).length ? (
        <Notice
          tone="danger"
          icon="alert-circle-outline"
          title={tr("Проверьте поля документа")}
          body={describeErrors(t, errors)}
        />
      ) : null}
      {save.error && !(isApiError(save.error) && save.error.code === "VALIDATION") ? (
        <ErrorState error={save.error} />
      ) : null}

      {done ? (
        <Notice
          tone="success"
          icon="checkmark-circle-outline"
          title={signed ? tr("Документ подписан") : tr("Черновик сохранён")}
          body={
            signed
              ? tr("Подпись и печать поставлены. Пациент увидит документ в разделе «Документы».")
              : tr("Пациенту черновик не виден, пока вы его не подпишете.")
          }
        />
      ) : null}

      <View style={styles.actions}>
        {signed && done?.url ? (
          <Button
            title={tr("Открыть документ")}
            variant="secondary"
            onPress={() => void Linking.openURL(done.url!)}
          />
        ) : null}
        {!signed ? (
          <>
            <Button
              title={tr("Подписать и выдать пациенту")}
              disabled={!canSign}
              loading={save.isPending && save.variables?.body.status === "signed"}
              onPress={() => submit("signed")}
            />
            {!canSign ? (
              <AppText variant="caption" tone="muted">
                {tr("Подпись или печать не загружены в МИС.")}
              </AppText>
            ) : null}
            <Button
              title={tr("Сохранить черновик")}
              variant="secondary"
              loading={save.isPending && save.variables?.body.status === "draft"}
              onPress={() => submit("draft")}
            />
          </>
        ) : null}
        <Button title={tr("К документам приёма")} variant="quiet" onPress={onClose} />
      </View>
    </>
  );
}

/** A new certificate is usually issued today: empty date fields start with today's date. */
function withToday(template: ProtocolTemplate, values: ProtocolValues): ProtocolValues {
  const next = { ...values };
  for (const f of template.sections.flatMap((s) => s.fields)) {
    if (f.type === "date" && (next[f.id] === undefined || next[f.id] === "")) {
      next[f.id] = todayInMyDoc();
    }
  }
  return next;
}

function withoutKey(record: Record<string, string>, key: string): Record<string, string> {
  const next = { ...record };
  delete next[key];
  return next;
}

function describeErrors(template: ProtocolTemplate, errors: Record<string, string>): string {
  const labels = new Map(template.sections.flatMap((s) => s.fields.map((f) => [f.id, f.label])));
  return Object.entries(errors)
    .map(([id, message]) => `${labels.get(id) ?? id}: ${message.toLowerCase()}`)
    .join("; ");
}

const styles = StyleSheet.create({
  list: { gap: space.md },
  head: { gap: space.xs },
  actions: { gap: space.sm },
  between: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: space.sm,
  },
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: space.sm, marginTop: space.sm, flexWrap: "wrap" },
  seal: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    marginTop: space.sm,
    padding: space.sm,
    backgroundColor: colors.surface,
    borderRadius: 10,
  },
  signature: { width: 150, height: 50 },
  stamp: { width: 90, height: 90 },
});
