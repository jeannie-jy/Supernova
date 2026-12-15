import { Annotation, END, START, StateGraph, interrupt } from "@langchain/langgraph";
import type { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import type { GenerationStage } from "@supernova/shared";

const workflowState = Annotation.Root({
  attemptId: Annotation<string>(),
  decision: Annotation<ReviewDecision>(),
  revision: Annotation<number>({ reducer: (_, next) => next, default: () => 0 }),
  feedback: Annotation<string>(),
  repairPending: Annotation<boolean>(),
});

export type ReviewDecision = "allowed" | "rejected" | "needs_review";
export type Repair = { feedback: string };
export type StageContext = { revision: number; feedback?: string; protocolVersion?: 1 | 2 };

export type WorkflowStage = (
  stage: GenerationStage,
  attemptId: string,
  signal: AbortSignal | undefined,
  leaseGeneration: number,
  context?: StageContext,
) => Promise<ReviewDecision | Repair | void>;

export function generationWorkflow(
  checkpointer: PostgresSaver,
  execute: (stage: GenerationStage, attemptId: string, signal: AbortSignal | undefined,
    context: StageContext) => Promise<ReviewDecision | Repair | void>,
) {
  const run = (stage: GenerationStage) => async (
    state: typeof workflowState.State, config: { signal?: AbortSignal },
  ) => {
    config.signal?.throwIfAborted();
    const decision = await execute(stage, state.attemptId, config.signal, state);
    config.signal?.throwIfAborted();
    if (decision && typeof decision === "object") {
      return { revision: state.revision + 1, feedback: decision.feedback, repairPending: true };
    }
    if (stage === "test_game") return { repairPending: false };
    return decision ? { decision } : {};
  };
  return new StateGraph(workflowState)
    .addNode("review_input", run("review_input"))
    .addNode("await_review", () => ({
      decision: interrupt("awaiting_input_review") === "allowed" ? "allowed" as const : "rejected" as const,
    }))
    .addNode("understand_assets", run("understand_assets"))
    .addNode("plan_game", run("plan_game"))
    .addNode("generate_game", run("generate_game"))
    .addNode("generate_images", run("generate_images"))
    .addNode("build_game", run("build_game"))
    .addNode("test_game", run("test_game"))
    .addNode("register_version", run("register_version"))
    .addEdge(START, "review_input")
    .addConditionalEdges("review_input", (state) => {
      if (state.decision === "needs_review") return "await_review";
      return state.decision === "allowed" ? "understand_assets" : END;
    }, ["await_review", "understand_assets", END])
    .addConditionalEdges("await_review", (state) => state.decision === "allowed" ? "understand_assets" : END, [
      "understand_assets", END,
    ])
    .addEdge("understand_assets", "plan_game")
    .addEdge("plan_game", "generate_game")
    .addEdge("generate_game", "generate_images")
    .addEdge("generate_images", "build_game")
    .addEdge("build_game", "test_game")
    .addConditionalEdges("test_game", (state) =>
      state.repairPending ? "generate_game" : "register_version",
    ["generate_game", "register_version"])
    .addEdge("register_version", END)
    .compile({ checkpointer });
}
