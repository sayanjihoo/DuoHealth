import {
  LabChatIntentSchema,
  LabMarkerSchema,
  LabQuestionCueSchema,
  groundLabChat,
  type LabChatRequest,
  type LabChatResponse,
} from "@mydoc/shared";
import { z } from "zod";
import { checkedLabExample } from "./examples";
import { exampleCompletion, type AssistantModelConfig } from "./model";
import { previewGuidance } from "./previewGuidance";

const ModelReplySchema = z.strictObject({
  topic: LabChatIntentSchema.shape.topic,
  markers: z.array(LabMarkerSchema).max(4),
  guidance: z.string().trim().min(12).max(200),
  focus: LabQuestionCueSchema.optional(),
});

// The model writes conversational guidance. Clinical explanations, claims about what is on
// the form, and any numeric data are rendered by application code. The vocabulary below restricts
// the generated question to preparation, discussing context, or checking an earlier result.
const wording = {
  ru: {
    open: /^(?:что|какие|какой|как|можно ли|стоит ли|нужно ли|когда)\s/u,
    statement: /^(?:на при[её]ме|с врачом|можно|полезно|сначала|для сравнения)\s/u,
    words:
      "а в во и или что какие какой как можно ли стоит нужно когда для до на с со к около из по об о при этих этой этом этот это его её ее ваш ваши у вместе обсудить обсуждать уточнить узнать спросить рассказать показать взять сравнить повторить проверить посмотреть понять подготовить полезно лучше сначала подробнее дальше врач врачом врача врачу приём приёме приёма прием приеме приема консультации вопросы вопрос контекст результат результаты результатами результатов анализ анализы анализа анализов данные данных показатели показатель показателя показателей другие других прошлые прошлых предыдущие предыдущих новый новое бланк бланке бланка интервал интервалом референс референсом единицы единиц измерения сравнения интервалы врачебном".split(
        " ",
      ),
    example: "Какие прошлые результаты стоит показать врачу на приёме?",
  },
  kk: {
    open: /^(?:қандай|қалай|нені|не|қашан|қай|қайсысын)\s/u,
    statement: /^(?:қабылдауда|дәрігермен|алдымен|салыстыру үшін|дәрігерге)\s/u,
    words:
      "қандай қалай нені не қашан қай қайсысын мен және немесе туралы үшін осы бұл оны оған менің сіз өз тағы бірге алдымен кейін дейін керек қажет болады мүмкін дәрігер дәрігерге дәрігерден дәрігермен дәрігердің сұрақ сұрақтар сұрақтарды сұрауға сұраған сұрау талқылауға талқылау түсіну нақтылауға нақтылау қайта тексеру тексеруге көрсету көрсетуге көрсетуім дайындау дайындалуға салыстыру салыстыруға өлшеу бұрынғы алдыңғы басқа қабылдауда кеңес кеңесте кеңеске нәтиже нәтижені нәтижелер нәтижелерді нәтижелері нәтижелерін көрсеткіш көрсеткішті көрсеткіштер көрсеткіштерді талдау талдауды талдаулар талдауларды бланк бланкіде бланкте аралық аралықты шек өлшем өлшемдер өлшемдерді бірліктері бірліктерін жайлы қарастырған қарастыруға дұрыс пайдалы".split(
        " ",
      ),
    example: "Қандай алдыңғы нәтижелерді дәрігерге көрсету керек?",
  },
} as const;

export async function labChat(
  request: LabChatRequest,
  model?: AssistantModelConfig,
  fetchModel?: typeof fetch,
): Promise<LabChatResponse> {
  const rows = checkedLabExample(request.example);
  const local = groundLabChat(request, rows);
  const { intent } = local;
  if (intent.topic === "clinical" || intent.topic === "clarify") return local;
  if (!model) return { ...local, provider: "unconfigured" };
  if (request.preview) return previewGuidance(request, local, model);

  const language = wording[request.locale];
  const allowed = new Set(language.words);
  const expected = local.rows.map((row) => row.marker).sort();
  const reply = await exampleCompletion(
    model,
    ModelReplySchema,
    [
      "You are contributing a brief conversational reply to a synthetic lab teaching chat.",
      "The app renders verified facts and explanations independently. Do not repeat facts or make clinical claims.",
      "Use the resolved intent, educational cues and conversation history. Compose a neutral preparation sentence or a question the patient could ask a doctor about the current topic. Keep the reply useful for that precise topic.",
      "Answer in the requested locale using only the supplied words. Use a full stop for a statement and a question mark for a question. Maximum two sentences.",
      "Return JSON fields topic, markers and guidance. Copy topic and the exact relevantMarkers array from the input. If helpful, include focus with one of the input intent cues except reference.",
      "Start a question with что, какие, какой, как, можно ли, стоит ли, нужно ли, когда (RU) or қандай, қалай, нені, не, қашан, қай, қайсысын (KK). Start a statement with на приёме, с врачом, можно, полезно, сначала, для сравнения (RU) or қабылдауда, дәрігермен, алдымен, салыстыру үшін, дәрігерге (KK).",
    ].join(" "),
    {
      locale: request.locale,
      example: request.example,
      rows,
      history: request.history,
      intent,
      relevantMarkers: expected,
      vocabulary: [...allowed],
      exampleQuestion: language.example,
    },
    fetchModel,
  );
  if (
    !reply ||
    reply.topic !== intent.topic ||
    [...reply.markers].sort().join(",") !== expected.join(",") ||
    (reply.focus && (reply.focus === "reference" || !intent.cues?.includes(reply.focus)))
  ) {
    return { ...local, provider: "fallback" };
  }
  const text = reply.guidance.toLowerCase();
  const sentences = text.match(/[^.?]+[.?]/gu)?.map((part) => part.trim()) ?? [];
  const safe =
    /^[\p{Script=Cyrillic} ,.?]+[.?]$/u.test(text) &&
    sentences.length >= 1 &&
    sentences.length <= 2 &&
    sentences.join(" ") === text &&
    sentences.every((sentence) => {
      const opening = sentence.endsWith("?") ? language.open : language.statement;
      return (
        opening.test(sentence) &&
        sentence
          .slice(0, -1)
          .split(/[ ,]+/u)
          .every((word) => allowed.has(word))
      );
    });
  if (!safe) return { ...local, provider: "fallback" };
  return {
    ...local,
    mode: "model",
    provider: "used",
    guidance: reply.guidance,
    ...(reply.focus ? { focus: reply.focus } : {}),
  };
}
