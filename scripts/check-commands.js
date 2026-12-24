const { slashCommands, prefixCommands } = require("../src/bot/commands");

const names = slashCommands.map((command) => command.name);
const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
if (duplicates.length) {
  console.error("Duplicate slash command names:", [...new Set(duplicates)].join(", "));
  process.exit(1);
}
if (slashCommands.length > 100) {
  console.error("Discord global slash command limit exceeded:", slashCommands.length);
  process.exit(1);
}

const requiredTicketCommands = [
  "ticket-setup",
  "ticket-panels",
  "ticket-type-add",
  "ticket-type-edit",
  "ticket-type-roles",
  "ticket-type-requirements",
  "ticket-type-toggle",
  "ticket-question-add",
  "ticket-question-remove",
  "ticket-panel-edit",
  "ticket-panel-toggle",
  "ticket-panel-logs",
  "ticket-type-delete",
  "ticket-type-order"
];
const missing = requiredTicketCommands.filter((name) => !prefixCommands.has(name));
if (missing.length) {
  console.error("Missing ticket administration commands:", missing.join(", "));
  process.exit(1);
}

for (const command of slashCommands) {
  if (!command.name || command.name.length > 32 || !command.description || command.description.length > 100) {
    console.error("Invalid slash command definition:", command.name || "(unnamed)");
    process.exit(1);
  }
}

console.log(
  "Slash command registry passed: " + slashCommands.length +
  " unique commands; " + requiredTicketCommands.length + " ticket administration commands present."
);
