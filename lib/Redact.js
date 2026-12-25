'use strict';

/**
 * Takes device and zone names and ids out of free text (error messages, event details), for the
 * anonymized diagnostics report. Such text comes from anywhere, so it cannot be built from labels
 * like the rest of the report.
 */

// Any other id of Homey's form, of something that is not known here.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A function that replaces every known name or id in a text.
 * @param {Array<[string, () => string]>} known Name or id, and what to write instead. The first
 *   entry of a text wins. The label is asked for only when the text is found.
 */
function redactor(known) {
  const labels = new Map();
  for (const [text, label] of known) {
    if (typeof text === 'string' && text.trim() && !labels.has(text)) labels.set(text, label);
  }
  // Longest first, so that "Heater 2" is not read as "Heater"; whole words only, so that a device
  // called "Ev" leaves "Every" alone.
  const alternatives = [...labels.keys()].sort((a, b) => b.length - a.length).map(escape);
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...alternatives, UUID].join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  return (text) => text.replace(pattern, (found) => (labels.has(found) ? labels.get(found)() : '(id)'));
}

module.exports = { redactor };
