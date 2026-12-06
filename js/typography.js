/* ==========================================================================
   Intent Collective: typography
   Line breaking, applied to the text of every paragraph and list item.
   Links and other markup are left as they are.

   1. Names stay together: "Design Fellows", "Principal Design Fellow",
      "Intent Collective", "US Eastern" never split across two lines.
   2. "a" and "an" stay with the word that follows, so no line ends on them.
   3. The last words of a paragraph stay together (three in a wide paragraph,
      two in a narrow column), so a paragraph never ends on a single word.
   Text added later, such as posts and debate cards, is set with typeset(el)
   once it is visible, since the column width decides rule 3.

   Quotes, applied when a post, link, or debate is published (see the end).
   Straight quotes become typographer's quotes, and three periods become one
   ellipsis. Web addresses and [img:] / [video:] tags are left as they are.
   ========================================================================== */

var NBSP = "\u00A0";
var NAMES = /\b(Principal Design Fellows?|Design Fellows?|Intent Collective|INTENT COLLECTIVE|US Eastern)\b/g;
var ARTICLES = /\b(a|an)\s+(?=\S)/gi;

function bind(str) {
  return str
    .replace(NAMES, function (m) { return m.replace(/\s+/g, NBSP); })
    .replace(ARTICLES, function (m, w) { return w + NBSP; });
}

function typeset(root) {
  root.querySelectorAll("p, li").forEach(function (el) {
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    var nodes = [], node;
    while ((node = walker.nextNode())) nodes.push(node);

    nodes.forEach(function (n) { n.nodeValue = bind(n.nodeValue); });

    if (el.textContent.trim().split(/\s+/).length < 5) return;

    /* Rule 3: bind the last two words in a narrow column, three in a wide
       paragraph. (Three in a narrow column would jump down together and leave
       the line above short.) */
    var wide = el.getBoundingClientRect().width >= 480;

    var last = null;
    nodes.forEach(function (n) { if (n.nodeValue.trim()) last = n; });
    if (!last) return;

    var text = last.nodeValue;
    var tail = text.match(/\s*$/)[0];
    var body = text.slice(0, text.length - tail.length);

    var bound = wide ? body.replace(/\s+(\S+)\s+(\S+)$/, NBSP + "$1" + NBSP + "$2") : body;
    if (bound === body) bound = body.replace(/\s+(\S+)$/, NBSP + "$1");
    last.nodeValue = bound + tail;
  });
}

typeset(document);

/* Quotes. An opening quote follows the start of the text, a space, an opening
   bracket, a dash, or another opening quote. Every other quote closes, which
   also makes the apostrophe. An apostrophe before a decade (’90s) is kept.
   A quote right after a digit stays straight and serves as a prime (6' 2"),
   since DM Sans has none, unless a letter follows (1990’s). */
var QUOTE_SKIP = /(\[(?:img|video):[^\]]*\]|https?:\/\/\S+)/;
var QUOTE_OPEN = "(^|[\\s([{\u2013\u2014\u201C\u2018])";

function smartQuotes(text, before) {
  var prev = before || "";
  return text.split(QUOTE_SKIP).map(function (part, i) {
    if (i % 2 === 0) {
      part = (prev + part)
        .replace(/\.\.\./g, "\u2026")
        .replace(new RegExp(QUOTE_OPEN + '"', "g"), "$1\u201C")
        .replace(/(?<!\d)"/g, "\u201D")
        .replace(new RegExp(QUOTE_OPEN + "'(?!\\d\\ds)", "g"), "$1\u2018")
        .replace(/(?<!\d)'|'(?=\p{L})/gu, "\u2019")
        .slice(prev.length);
    }
    prev = part.slice(-1) || prev;
    return part;
  }).join("");
}

/* The same for rich text. Each text node is read after the one before it, so
   a quote at the edge of bold or a link still turns the right way. A new
   block or a line break starts afresh. */
function smartQuotesIn(root) {
  var walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, null);
  var before = "", node;
  while ((node = walker.nextNode())) {
    if (node.nodeType === 1) {
      if (/^(BR|P|DIV|LI|H[1-6]|BLOCKQUOTE)$/.test(node.tagName)) before = "";
    } else {
      node.nodeValue = smartQuotes(node.nodeValue, before.slice(-1));
      before = node.nodeValue || before;
    }
  }
}
