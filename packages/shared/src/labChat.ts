import {
  LAB_CHAT_MAX_INPUT,
  type LabChatIntent,
  type LabChatRequest,
  type LabChatResponse,
  type LabFact,
  type LabMarker,
} from "./api/assistant";

const markers: [LabMarker, RegExp][] = [
  ["hemoglobin", /гем[оа]глобин|haemoglobin|hemoglobin|\bhgb\b/iu],
  ["leukocytes", /лейкоцит|ақ\s+қан\s+жасуш|[wW][bB][cC]/iu],
  ["ferritin", /фер(?:р)?итин|ferritin/iu],
  [
    "iron",
    /сывороточн\p{L}*\s+желез|сарысу\p{L}*\s+темір|(?<!\p{L})(?:железо|темір)(?!\p{L})|\bserum iron\b/iu,
  ],
];
const clinical =
  /доз\p{L}*|назнач|лечит|стероид|антибиот|таблет|лекарств|препарат|принима|принять|пить\s+желез|отмен\p{L}*\s+леч|диагноз|анеми|қан\s*аздық|болезнь\s+у\s+меня|\d\s*мг|қанша\s*(?:мг|іш|қабылда)|д[әе]рі(?!гер)|дозасы|ішу\s+керек|ішсем|емдел|ем\s+қолдан|prescri|dosage/iu;
const visit =
  /спрос|подготов|что\s+(?:делать|сделать)|дальше|к\s+врачу|на\s+при[её]м|на\s+консультац|дәрігер\p{L}*|сұра\p{L}*|дайындал|не\s+істе/iu;
const ironCause =
  /(?:дефицит|нехват|мало|недостат|пониж[её]н)\p{L}*\s+(?:уров\p{L}*\s+)?желез|желез\p{L}*\s+не\s+хвата|темір\p{L}*\s+(?:жетіспе|тапш|аз)|(?:темір|желез)\p{L}*.+(?:дәлелде|доказыва)/iu;
const reference =
  /референс|сравн|единиц|разниц|границ|диапазон|салыстыр|өлшем|шек|аралық|интервал/iu;
const presence = /(?<!\p{L})есть(?!\p{L})|указан|в\s+бланке|бар\s*ма|көрсетіл|табыла/iu;
const explanation =
  /что\s+(?:это|значит|означает)|что\s+такое|зачем|почему|объя[сc]ни|расскажи|мағына|деген\s+не|нені\s+білдір|түсіндір|неге/iu;

/** Compact intent vocabulary that works without a model on the user's device. */
export function parseLabChat(text: string): LabChatIntent {
  const query = text.slice(0, LAB_CHAT_MAX_INPUT).normalize("NFKC").toLowerCase();
  const matches = markers.filter(([, pattern]) => pattern.test(query));
  const marker = matches.length === 1 ? matches[0]![0] : null;
  const detail = /подроб|толығырақ|неге|почему/iu.test(query);
  const intent = (topic: LabChatIntent["topic"], filter: LabChatIntent["filter"] = null) => ({
    topic,
    marker,
    filter,
    detail,
  });
  if (clinical.test(query)) return intent("clinical");
  if (visit.test(query)) return intent("visit");
  if (ironCause.test(query)) return intent("iron-cause");

  const filter = /ниже|понижен|төмен|төменгі/iu.test(query)
    ? "below"
    : /выше|повышен|жоғары/iu.test(query)
      ? "above"
      : /недоступ|нельзя\s+сравн|салыстыра\s+алмай/iu.test(query)
        ? "unavailable"
        : /в\s+норме|в\s+пределах|қалыпты/iu.test(query)
          ? "within"
          : null;
  if (filter && filter !== "unavailable") return intent("results", filter);
  if (reference.test(query)) return intent("compare");
  if (filter) return intent("results", filter);
  if (matches.length > 1) return intent("clarify");
  if (marker && presence.test(query) && !explanation.test(query)) return intent("presence");
  if (marker || explanation.test(query) || /этот\s+показатель|осы\s+көрсеткіш/iu.test(query)) {
    return intent("explain");
  }
  if (/результат|бланк|нәтиже|талдау|көрсеткіш|қағаз/iu.test(query)) return intent("results");
  return intent("clarify");
}

/** Resolve references against the same example's facts. History contains only committed intents. */
export function groundLabChat(request: LabChatRequest, facts: readonly LabFact[]): LabChatResponse {
  const { current, history } = request;
  const previous =
    history
      .slice()
      .reverse()
      .find((turn) => turn.marker !== null)?.marker ?? null;
  const focused = current.marker ?? previous;
  const intent = { ...current };
  let rows: LabFact[] = [];

  if (intent.topic === "results") {
    rows = facts.filter(
      (fact) =>
        (!intent.marker || fact.marker === intent.marker) &&
        (!intent.filter || fact.status === intent.filter),
    );
    intent.marker ??= rows.length === 1 ? rows[0]!.marker : null;
  } else if (intent.topic !== "clinical" && intent.topic !== "clarify") {
    intent.marker = focused;
    if (focused) rows = facts.filter((fact) => fact.marker === focused);
    else if (intent.topic === "compare") rows = [...facts];
    else if (intent.topic === "explain" || intent.topic === "presence") intent.topic = "clarify";
  }
  return { mode: "local", provider: "skipped", intent, rows, guidance: null };
}
