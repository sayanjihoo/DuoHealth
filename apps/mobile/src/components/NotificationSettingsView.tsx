import { Linking, Pressable, StyleSheet, Switch, View } from "react-native";
import { neutralPushText, type NotificationSettingDto } from "@mydoc/shared";
import { usePushOnThisPhone, useSetPush } from "@/api/notifications";
import { colors, radius, space, touch } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Button } from "./Button";
import { Notice } from "./Pieces";
import { Screen } from "./Screen";
import { ErrorState, LoadingState } from "./States";
import { tr } from "@/i18n/tr";
import { awaitingData } from "@/lib/queryState";

/**
 * Push settings of the active role (ТЗ 8.2): push on this phone, and which events to push.
 * The defaults follow the channel matrix (no push for what the clinic's WhatsApp already sends).
 */
export function NotificationSettingsView() {
  const push = usePushOnThisPhone();
  const setPush = useSetPush();
  const { settings } = push;

  return (
    <Screen refreshing={settings.isRefetching} onRefresh={() => void settings.refetch()}>
      <PhoneSection push={push} />

      <View style={styles.section}>
        <AppText variant="title3" accessibilityRole="header">
          {tr("Какие события присылать")}
        </AppText>
        {awaitingData(settings) ? <LoadingState /> : null}
        {settings.error ? (
          <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
        ) : null}
        {setPush.error ? <ErrorState error={setPush.error} /> : null}
        <View style={styles.group}>
          {settings.data?.settings.map((s) => (
            <EventRow
              key={s.event}
              setting={s}
              onChange={(value) => setPush.mutate({ event: s.event, push: value })}
            />
          ))}
        </View>
        {settings.data ? (
          <AppText variant="caption" tone="muted">
            {tr(
              "Во «Входящих» приложения события видны всегда. Push не содержит медицинских сведений, клиники и времени — только «{{body}}»",
              { body: neutralPushText(settings.data.role, "appointment.updated").body },
            )}
          </AppText>
        ) : null}
      </View>
    </Screen>
  );
}

function PhoneSection({ push }: { push: ReturnType<typeof usePushOnThisPhone> }) {
  const { permission, active, serverEnabled, enable, disable } = push;
  const blocked = enable.data ?? null;

  let body: React.ReactNode;
  if (!serverEnabled) {
    body = (
      <Notice
        tone="neutral"
        icon="notifications-off-outline"
        title={tr("Push выключены на сервере")}
        body={tr("Новые события приходят во «Входящие» приложения.")}
      />
    );
  } else if (permission?.kind === "unsupported") {
    body = (
      <Notice
        tone="neutral"
        icon="phone-portrait-outline"
        title={tr("Push недоступны в этой версии")}
        body={tr(permission.reason)}
      />
    );
  } else if (permission?.kind === "denied" || blocked?.kind === "denied") {
    body = (
      <>
        <Notice
          tone="warning"
          icon="notifications-off-outline"
          title={tr("Уведомления запрещены в настройках телефона")}
          body={tr("Разрешите уведомления для MyDoc в настройках телефона и вернитесь сюда.")}
        />
        <Button
          title={tr("Открыть настройки телефона")}
          variant="secondary"
          onPress={() => void Linking.openSettings()}
        />
      </>
    );
  } else if (active) {
    body = (
      <>
        <Notice
          tone="success"
          icon="notifications-outline"
          title={tr("Push включены на этом телефоне")}
          body={tr(
            "Приходят только для текущей роли. После выхода из аккаунта push на этот телефон не приходят.",
          )}
        />
        {disable.error ? <ErrorState error={disable.error} /> : null}
        <Button
          title={tr("Выключить push на этом телефоне")}
          variant="quiet"
          loading={disable.isPending}
          onPress={() => disable.mutate()}
        />
      </>
    );
  } else {
    body = (
      <>
        {enable.error ? <ErrorState error={enable.error} /> : null}
        <Button
          title={tr("Включить push")}
          hint={tr("Телефон спросит разрешение на уведомления")}
          loading={enable.isPending || permission === null}
          onPress={() => enable.mutate()}
        />
      </>
    );
  }

  return (
    <View style={styles.section}>
      <AppText variant="title2" accessibilityRole="header">
        {tr("Уведомления")}
      </AppText>
      {body}
    </View>
  );
}

function EventRow({
  setting,
  onChange,
}: {
  setting: NotificationSettingDto;
  onChange: (value: boolean) => void;
}) {
  const note = setting.whatsapp
    ? tr("Клиника уже присылает это в WhatsApp")
    : tr("В WhatsApp не приходит — рекомендуем оставить push");
  return (
    <Pressable
      onPress={() => onChange(!setting.push)}
      accessibilityRole="switch"
      accessibilityState={{ checked: setting.push }}
      accessibilityLabel={`${tr(setting.label)}. ${note}`}
      style={styles.row}
    >
      <View style={styles.rowText}>
        <AppText variant="body">{tr(setting.label)}</AppText>
        <AppText variant="caption" tone="muted">
          {note}
        </AppText>
      </View>
      <Switch
        value={setting.push}
        onValueChange={onChange}
        trackColor={{ true: colors.primary, false: colors.line }}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  row: {
    minHeight: touch + space.md,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  rowText: { flex: 1, gap: space.xxs },
});
