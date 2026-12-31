// A private count of visitors, for our own use reports. The finder page keeps a random number in the
// browser (finder.html, "nesh_vid") and sends it with each chat; the same number seen again is the same
// browser back again. It holds no name, email, address or IP, and nothing is kept in memory here: the
// note is only written into the chat log's own line. Off switch: VISITOR_NOTE=off.
export function visitorNote(visitor, userAgent = "") {
  if (process.env.VISITOR_NOTE === "off") return "";
  const id = String(visitor || "").toLowerCase();
  if (!/^[a-f0-9]{12}$/.test(id)) return "";
  return ` [v: ${id} ${/Mobi|Android|iPhone|iPad/i.test(String(userAgent)) ? "phone" : "computer"}]`;
}
