import {
  LAB_CHAT_MAX_INPUT,
  type LabChatIntent,
  type LabChatRequest,
  type LabChatResponse,
  type LabFact,
  type LabMarker,
  type LabQuestionCue,
} from "./api/assistant";
import { recognizeLabTopic } from "./labChatIntentModel";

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
  /доз\p{L}*|назнач|лечит|стероид|антибиот|таблет|лекарств|препарат|принима|принять|пить\s+желез|отмен\p{L}*\s+леч|диагноз|анеми|қан\s*аздық|болезнь\s+у\s+меня|\d\s*мг|сколько\s*(?:мг|миллиграмм|таблет)|қанша\s*(?:мг|іш|қабылда)|д[әе]рі(?!гер)|дозасы|(?:темір|витамин|қоспа)\p{L}*\s+(?:іш|қабылда)|емдел|ем\s+қолдан|(?:какие|какой|қандай|қай)\s+витамин\p{L}*|prescri|dosage/iu;
const visit =
  /спрос|подготов|что\s+(?:делать|сделать)|дальше|к\s+врачу|на\s+при[её]м|на\s+консультац|дәрігер\p{L}*|сұра\p{L}*|дайындал|не\s+істе/iu;
const ironCause =
  /(?:дефицит|нехват|мало|недостат|пониж[её]н)\p{L}*\s+(?:уров\p{L}*\s+)?желез|желез\p{L}*\s+не\s+хвата|темір\p{L}*\s+(?:жетіспе|тапш|аз)|(?:темір|желез)\p{L}*.+(?:дәлелде|доказыва)/iu;
const reference =
  /референс|сравн|единиц|разниц|границ|диапазон|салыстыр|өлшем|шек|аралық|интервал/iu;
const presence = /(?<!\p{L})есть(?!\p{L})|указан|в\s+бланке|бар\s*ма|көрсетіл|табыла/iu;
const explanation =
  /что\s+(?:это|значит|означает)|что\s+такое|зачем|почему|объя[сc]ни|расскажи|мағына|деген\s+не|нені\s+білдір|түсіндір|неге/iu;
const raise =
  /повысить|повышать|поднять|поднимать|увеличить|увеличивать|көтер\p{L}*|арттыр\p{L}*|жоғарылат\p{L}*/iu;
const lower = /понизить|понижать|снизить|снижать|уменьшить|төмендет\p{L}*|азайт\p{L}*/iu;
const improve =
  /улучшить|улучшать|улучшение|нормализ\p{L}*|привести\s+в\s+норму|жақсарт\p{L}*|қалыпқа\s+келтір\p{L}*|қалыпты\s+деңгейге.+қайтар/iu;
const food =
  /питан\p{L}*|рацион\p{L}*|диет\p{L}*|продукт\p{L}*|(?<!\p{L})(?:еда|еду|кушать|жеген)(?!\p{L})|что\s+(?:можно\s+)?есть(?=[?.,!]|\s+(?:для|при|чтобы|когда|если)|\s*$)|тағам\p{L}*|тамақ\p{L}*|мәзір\p{L}*/iu;
const recheck =
  /пересда\p{L}*|повтор\p{L}*\s+(?:анализ|измерен)\p{L}*|натощак|сдать\s+кровь|подготов\p{L}*\s+к\s+анализ\p{L}*|қан\s+тапсыр\p{L}*|ашқарын\p{L}*|аш\s+қарын\p{L}*|қайта\s+тапсыр\p{L}*|(?:таңғы\s+ас|таңертең\s+тамақ)\p{L}*.+(?:нәтиже|талдау)/iu;
const concern =
  /опасно|срочно|критич\p{L}*|переживат\p{L}*|қауіп\p{L}*|шұғыл|қорқыныш\p{L}*|алаңда\p{L}*|уайымда\p{L}*/iu;
const causes =
  /из.?за\s+чего|что\s+(?:могло\s+)?повлия\p{L}*|в\s+ч[её]м\s+причина|отчего|себеб\p{L}*|не\s+әсер|ықпал\s+ет/iu;
const asksRequirement =
  /^(?:а\s+)?(?:это\s+)?обязательно\s*(?:ли)?[?!. ]*$|^(?:ал\s+)?(?:бұл\s+)?міндетті\s*ме[?!. ]*$/iu;
const alreadyConsumed =
  /^(?:а\s+)?(?:что\s+)?если\s+(?:я\s+)?уже\s+(?:выпил\p{L}*|пил\p{L}*|поел\p{L}*)[?!. ]*$|^(?:ал\s+)?(?:ішіп|жеп)\s+қойсам\s*(?:ше)?[?!. ]*$/iu;

const cuePatterns: ReadonlyArray<readonly [LabQuestionCue, RegExp]> = [
  ["ferritin", /фер(?:р)?итин|ferritin/iu],
  ["iron-food", /мяс[оае]|бобов|греч|желез\p{L}*\s+в\s+ед|темір\p{L}*\s+бай|етте|бұршақ/iu],
  ["vitamin-c", /витамин\p{L}*\s+[cс](?!\p{L})|[cс]\s+дәрумен|аскорбин/iu],
  ["coffee", /кофе|кофеин|кофені|coffee/iu],
  ["exercise", /спорт|трениров|пробеж|бегал|жүгір|жаттығ/iu],
  ["fasting", /натощак|ашқарын|аш\s+қарын|завтрак|таңғы\s+ас/iu],
  ["repeat", /пересда|повтор\p{L}*\s+анализ|қайта\s+тапсыр|талдау\p{L}*\s+қайтал/iu],
  ["trend", /прошл\p{L}*|предыдущ\p{L}*|динамик\p{L}*|алдыңғ\p{L}*|бұрынғ\p{L}*/iu],
  ["reference", /референс|интервал|бланк\p{L}*\s+шек|аралық/iu],
  ["urgency", concern],
];

/** Compact intent vocabulary that works without a model on the user's device. */
export function parseLabChat(text: string): LabChatIntent {
  const query = text.slice(0, LAB_CHAT_MAX_INPUT).normalize("NFKC").toLowerCase();
  const matches = markers.filter(([, pattern]) => pattern.test(query));
  const cues = cuePatterns
    .filter(([, pattern]) => pattern.test(query))
    .map(([cue]) => cue)
    .slice(0, 4);
  const marker = matches.length === 1 ? matches[0]![0] : null;
  const detail = /подроб|толығырақ|неге|почему/iu.test(query);
  const intent = (topic: LabChatIntent["topic"], filter: LabChatIntent["filter"] = null) => ({
    topic,
    marker,
    filter,
    detail,
    ...(cues.length ? { cues } : {}),
  });
  if (clinical.test(query)) return intent("clinical");
  if (asksRequirement.test(query.trim())) return { ...intent("clarify"), followUp: "requirement" };
  if (alreadyConsumed.test(query.trim())) return { ...intent("clarify"), followUp: "consumed" };
  if (ironCause.test(query)) return intent("iron-cause");
  if (cues.includes("trend") && /сравни|отлич|измен|динамик|салыстыр|өзгер/iu.test(query))
    return intent("compare");
  if (cues.includes("coffee") || cues.includes("exercise")) return intent("recheck");
  if (recheck.test(query)) return intent("recheck");
  if (food.test(query) || cues.includes("iron-food") || cues.includes("vitamin-c"))
    return intent("food");
  if (raise.test(query)) return intent("improve", "below");
  if (lower.test(query)) return intent("improve", "above");
  if (improve.test(query)) return intent("improve");
  if (concern.test(query)) return intent("concern");
  if (causes.test(query)) return intent("causes");

  const filter = /ниже|понижен|төмен|төменгі/iu.test(query)
    ? "below"
    : /выше|повышен|жоғары/iu.test(query)
      ? "above"
      : /недоступ|нельзя\s+сравн|салыстыра\s+алмай/iu.test(query)
        ? "unavailable"
        : /в\s+норме|в\s+пределах|қалыпты/iu.test(query)
          ? "within"
          : null;
  if (filter && filter !== "unavailable") {
    return intent(/почему|неге/iu.test(query) ? "causes" : "results", filter);
  }
  if (reference.test(query)) return intent("compare");
  if (filter) return intent("results", filter);
  if (visit.test(query)) return intent("visit");
  if (matches.length > 1) return intent("clarify");
  if (marker && presence.test(query) && !explanation.test(query)) return intent("presence");
  if (marker && /почему|неге/iu.test(query)) return intent("causes");
  if (marker || explanation.test(query) || /этот\s+показатель|осы\s+көрсеткіш/iu.test(query)) {
    return intent("explain");
  }
  const learned = recognizeLabTopic(query);
  if (learned) return intent(learned);
  if (/результат|бланк|нәтиже|талдау|көрсеткіш|қағаз/iu.test(query)) return intent("results");
  return intent("clarify");
}

/** Resolve references against the same example's facts. History contains only committed intents. */
export function groundLabChat(request: LabChatRequest, facts: readonly LabFact[]): LabChatResponse {
  const { current, history } = request;
  const last = history.at(-1);
  const previous =
    history
      .slice()
      .reverse()
      .find((turn) => turn.marker !== null)?.marker ?? null;
  const focused = current.marker ?? previous;
  const intent = { ...current };
  if (intent.followUp && last?.topic === "recheck") {
    const preparation = last.cues?.filter((cue) => cue === "coffee" || cue === "fasting");
    if (intent.followUp === "requirement" || preparation?.length === 1) {
      intent.topic = "recheck";
      intent.cues = last.cues;
    }
  }
  if (
    intent.topic === "explain" &&
    !current.marker &&
    !intent.cues &&
    last?.topic === "recheck" &&
    last.cues?.length
  ) {
    intent.topic = "recheck";
    intent.cues = last.cues;
  }
  let rows: LabFact[] = [];

  if (intent.topic === "results") {
    rows = facts.filter(
      (fact) =>
        (!intent.marker || fact.marker === intent.marker) &&
        (!intent.filter || fact.status === intent.filter),
    );
    intent.marker ??= rows.length === 1 ? rows[0]!.marker : null;
  } else if (
    intent.topic === "improve" ||
    intent.topic === "causes" ||
    intent.topic === "concern" ||
    intent.topic === "food"
  ) {
    // A short follow-up can name an abnormal result by implication when the form has only one.
    const candidates = facts.filter((fact) =>
      intent.filter
        ? fact.status === intent.filter
        : fact.status === "below" || fact.status === "above",
    );
    intent.marker = focused ?? (candidates.length === 1 ? candidates[0]!.marker : null);
    rows = intent.marker ? facts.filter((fact) => fact.marker === intent.marker) : candidates;
  } else if (intent.topic !== "clinical" && intent.topic !== "clarify") {
    intent.marker = focused;
    if (focused) rows = facts.filter((fact) => fact.marker === focused);
    else if (intent.topic === "compare") rows = [...facts];
    else if (intent.topic === "explain" || intent.topic === "presence") intent.topic = "clarify";
  }
  const focus =
    (intent.topic === "recheck"
      ? intent.cues?.find((cue) => cue === "coffee" || cue === "fasting" || cue === "exercise")
      : undefined) ?? intent.cues?.find((cue) => cue !== "reference");
  return {
    mode: "local",
    provider: "skipped",
    intent,
    rows,
    guidance: null,
    ...(focus && intent.topic !== "clinical" && intent.topic !== "clarify" ? { focus } : {}),
  };
}
