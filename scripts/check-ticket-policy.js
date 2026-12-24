const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const service = fs.readFileSync(path.join(root, "src/services/ticket-system.js"), "utf8");
const commandHook = fs.readFileSync(path.join(root, "src/commands/tickets.js"), "utf8");

assert.doesNotMatch(service, /reopen/i, "Ticket lifecycle must not contain a reopen action.");
assert.match(service, /closed\s*\?\s*\[new ButtonBuilder\(\)\.setCustomId\(P \+ "delete:"/, "Closed tickets must expose delete, not reopen.");
assert.doesNotMatch(service, /SELECT \* FROM ticket_configs/, "Legacy Discord ticket configuration must not remain active.");
assert.match(commandHook, /website-only/, "Ticket configuration command hook must remain website-only.");

const closeButton = service.match(/if \(action === "close"\) \{([\s\S]*?)\n  \}/);
assert.ok(closeButton, "Ticket close action must exist.");
assert.match(closeButton[1], /if \(!\(await isStaff\(interaction, ticket\)\)\)/, "Only authorised staff may close tickets.");

const closeModal = service.match(/if \(a\[0\] === "close-reason"\) \{([\s\S]*?)\n  \}/);
assert.ok(closeModal, "Close-reason modal handler must exist.");
assert.match(closeModal[1], /if \(!\(await isStaff\(interaction, ticket\)\)\)/, "Modal submission must re-check staff permission.");

assert.match(service, /if \(transcriptEnabled\) \{/, "Transcript generation must be optional.");
assert.match(service, /expires_at<=NOW\(\) AND expired_at IS NULL/, "Expired transcript cleanup must be scheduled by expiry.");
assert.match(service, /content=CASE WHEN \$2 THEN NULL ELSE content END/, "Transcript content must remain until Discord copies are confirmed removed.");

console.log("Ticket policy checks passed: website-only configuration, no reopen, staff-only close, optional transcripts and safe expiry.");
