// Imported before every schema: Zod probes for eval with the Function constructor when it builds an object
// schema, which the CSP's Trusted Types refuse and report as a violation
import { z } from "zod";

z.config({ jitless: true });
