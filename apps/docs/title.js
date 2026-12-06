// Mintlify loads every .js file in this folder on every page. Its tab titles read "Page - HelloPie" and
// docs.json has no setting for the separator, so this rewrites them as "Page | HelloPie", like the web
// app's "Chat | HelloPie" (Ancung, 13 Nov). Only the browser tab changes: what the server sends (search
// engines, link previews) keeps Mintlify's own title. It runs again whenever Mintlify changes the title
// on a page change.
(function () {
  var SUFFIX = " - HelloPie";
  var fix = function () {
    var t = document.title;
    if (t.slice(-SUFFIX.length) === SUFFIX) document.title = t.slice(0, -SUFFIX.length) + " | HelloPie";
  };
  fix();
  var head = document.querySelector("head");
  if (head) new MutationObserver(fix).observe(head, { subtree: true, childList: true, characterData: true });
})();
