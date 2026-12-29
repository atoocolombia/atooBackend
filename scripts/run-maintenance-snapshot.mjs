#!/usr/bin/env node
import { runPortalReadTool } from "../src/lib/supportAssistantPortalTools.ts";

const userId = process.argv[2] ?? "USR-E2E-NAMMI";
const result = await runPortalReadTool("get_maintenance_snapshot", {}, userId);
console.log(JSON.stringify(result.result));