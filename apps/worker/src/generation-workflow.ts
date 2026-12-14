import { Annotation, END, START, StateGraph, interrupt } from "@langchain/langgraph";
import type { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import type { GenerationStage } from "@supernova/shared";

const workflowState = Annotation.Root({
  attemptId: Annotation<string>(),
  decision: Annotation<ReviewDecision>(),
});

export type ReviewDecision = "allowed" | "rejected" | "needs_review";

export type WorkflowStage = (
  stage: GenerationStage,
  attemptId: string,
  signal: AbortSignal | undefined,
  leaseGeneration: number,
) => Promise<ReviewDecision | void>;

export function generationWorkflow(
  checkpointer: PostgresSaver,
  execute: (stage: GenerationStage, attemptId: string, signal?: AbortSignal) => Promise<ReviewDecision | void>,
) {
  const run = (stage: GenerationStage) => async (
    state: typeof workflowState.State, config: { signal?: AbortSignal },
  ) => {
    config.signal?.throwIfAborted();
    const decision = await execute(stage, state.attemptId, config.signal);
    config.signal?.throwIfAborted();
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
    .addEdge("test_game", "register_version")
    .addEdge("register_version", END)
    .compile({ checkpointer });
}
