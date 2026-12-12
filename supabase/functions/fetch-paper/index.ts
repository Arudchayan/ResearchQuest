import { paperEdgeDependencies } from "../_shared/edge-paper-runtime.ts";
import { handleFetchPaper } from "./handler.ts";

Deno.serve((request) => handleFetchPaper(request, paperEdgeDependencies));
