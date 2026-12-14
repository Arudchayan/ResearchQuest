import { paperEdgeDependencies } from "../_shared/edge-paper-runtime.ts";
import { handleDeepResearch } from "./handler.ts";

Deno.serve((request) => handleDeepResearch(request, paperEdgeDependencies));
