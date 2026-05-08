function messageSegments(message) {
  if (Array.isArray(message)) return message;
  return parseCqMessage(String(message || ""));
}

function parseCqMessage(text) {
  const segments = [];
  const regex = /\[CQ:([^,\]]+)((?:,[^\]]+)*)\]/g;
  let last = 0;
  let match;

  while ((match = regex.exec(text))) {
    if (match.index > last) {
      segments.push({ type: "text", data: { text: text.slice(last, match.index) } });
    }
    const data = {};
    for (const part of match[2].slice(1).split(",")) {
      if (!part) continue;
      const [key, ...rest] = part.split("=");
      data[key] = rest.join("=");
    }
    segments.push({ type: match[1], data });
    last = regex.lastIndex;
  }

  if (last < text.length) {
    segments.push({ type: "text", data: { text: text.slice(last) } });
  }

  return segments;
}

function isMentioningSelf(message, selfId) {
  return messageSegments(message).some((seg) => seg.type === "at" && String(seg.data?.qq) === String(selfId));
}

function textWithoutMentions(message) {
  return messageSegments(message)
    .filter((seg) => seg.type !== "at")
    .map((seg) => (seg.type === "text" ? seg.data?.text || "" : ""))
    .join("")
    .trim();
}

function extractContentId(text, pattern) {
  const regex = new RegExp(pattern);
  const match = String(text || "").match(regex);
  return match ? match[0] : null;
}

function replyTarget(event) {
  if (event.message_type === "group") {
    return { type: "group", groupId: Number(event.group_id), userId: Number(event.user_id) };
  }
  if (event.message_type === "private") {
    return { type: "private", userId: Number(event.user_id) };
  }
  return null;
}

module.exports = {
  extractContentId,
  isMentioningSelf,
  replyTarget,
  textWithoutMentions,
};
