// Ticket configuration is intentionally website-only.
// Discord continues to handle ticket panel interactions and ticket lifecycle actions
// in src/services/ticket-system.js. Keep this module as a no-op registration hook
// so the existing command loader remains backwards-compatible.
module.exports = function registerTicketCommands(_registerCommand) {};
