import { IDEA_STAGES } from "./ideaStages";

/** The stages in their order, for a <Select>. */
export const StageOptions = () => <>{IDEA_STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}</>;
