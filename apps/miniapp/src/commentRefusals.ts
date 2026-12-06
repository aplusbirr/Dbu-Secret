/**
 * The app's own words for each refusal the comment endpoints send, by error code. English keeps the server's
 * sentences, which name the exact action; Amharic readers get these instead of English.
 */
export function commentRefusals(lang: 'en' | 'am'): Record<string, string> {
  if (lang === 'am') {
    return {
      unauthorized: 'መተግበሪያውን ዘግተው እንደገና ይክፈቱና ይሞክሩ።',
      banned: 'አሁን ይህን ማድረግ አይችሉም።',
      not_found: 'ይህ አስተያየት ወይም ምስጢር ከአሁን በኋላ አይገኝም።',
      forbidden: 'እንደ ጸሐፊው መመለስ የሚችለው ምስጢሩን የጻፈው ሰው ብቻ ነው።',
      validation_error: 'የላኩት ተቀባይነት አላገኘም። ይፈትሹና እንደገና ይሞክሩ።',
      comment_rate_limited: 'በጣም በፍጥነት አስተያየት እየሰጡ ነው። ትንሽ ቆይተው እንደገና ይላኩ።',
    };
  }
  return { comment_rate_limited: "You're commenting very fast. Wait a moment, then send it again." };
}

/**
 * The same for editing or deleting your own confession in My confessions. English keeps the server's sentences.
 */
export function confessionRefusals(lang: 'en' | 'am'): Record<string, string> {
  if (lang !== 'am') return {};
  return {
    unauthorized: 'መተግበሪያውን ዘግተው እንደገና ይክፈቱና ይሞክሩ።',
    not_found: 'ይህ ምስጢር ከአሁን በኋላ አይገኝም።',
    validation_error: 'የላኩት ተቀባይነት አላገኘም። ይፈትሹና እንደገና ይሞክሩ።',
    not_editable: 'ይህ ምስጢር ግምገማ እየጠበቀ ስላልሆነ ማስተካከል አይቻልም።',
    not_deletable: 'ይህ ምስጢር ከአሁን በኋላ ሊሰረዝ አይችልም።',
  };
}
