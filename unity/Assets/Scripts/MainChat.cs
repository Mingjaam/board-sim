// Floating chat with the assistant (web/js/chat.js). Messages go to the lab server, which runs
// the assistant in this project; what it does is shown as it happens.
using System;
using System.Text.RegularExpressions;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main {
    VisualElement chat, chatLog, chatTools; Button chatBubble, chatSubmit; TextField chatInput; ScrollView chatScroll;
    WsLink chatWs; bool chatBusy, chatFirst; double chatRetry = -1;

    /// Minimal formatting for assistant text: code spans, bold, line breaks.
    static string ChatFormat(string text) {
      string s = Ui.Esc(text);
      s = Regex.Replace(s, @"```[a-z]*\n?([\s\S]*?)```", m => $"<color=#b9e6ff>{m.Groups[1].Value.Trim()}</color>");
      s = Regex.Replace(s, @"`([^`\n]+)`", "<color=#b9e6ff>$1</color>");
      s = Regex.Replace(s, @"\*\*([^*\n]+)\*\*", "<b>$1</b>");
      return s;
    }

    void BuildChat() {
      chat = ui.Float("chat", "Claude", "chat", null, out var body, out var title);
      var head = title.parent; head.Insert(0, Ui.Box("dotx"));
      head.Add(Ui.Btn("새 대화", () => { if (!chatBusy && chatWs != null) chatWs.Send("{\"t\":\"reset\"}"); }, "flat"));
      head.Add(Ui.Btn("—", () => SetChatMin(true), "flat"));
      chatScroll = new ScrollView(ScrollViewMode.Vertical); chatScroll.AddToClassList("chat-log"); chatLog = chatScroll.contentContainer; body.Add(chatScroll);
      chatLog.Add(Ui.Lbl("배치나 실험을 말로 시키면 대신 해 줍니다. 예) \"RDK X5 두 대를 허브로 연결하고 서로 ping 해 봐\", \"모니터를 오른쪽으로 옮겨 줘\". 앱 코드 수정도 가능합니다.", "muted"));
      var form = Ui.Box("chat-form");
      chatInput = new TextField { multiline = true }; chatInput.style.flexGrow = 1; chatInput.style.flexShrink = 1; chatInput.style.marginRight = 6; chatInput.style.minHeight = 38; chatInput.style.whiteSpace = WhiteSpace.Normal;
      chatInput.textEdition.placeholder = "무엇을 할까요? (Enter 전송, Shift+Enter 줄바꿈)";
      chatInput.RegisterCallback<KeyDownEvent>(ev => {
        if ((ev.keyCode == KeyCode.Return || ev.keyCode == KeyCode.KeypadEnter) && !ev.shiftKey) { ev.StopPropagation(); chatInput.focusController?.IgnoreEvent(ev); if (string.IsNullOrEmpty(Input.compositionString)) ChatSubmit(); }
        else if (ev.character == '\n' && !ev.shiftKey) { ev.StopPropagation(); chatInput.focusController?.IgnoreEvent(ev); }
      }, TrickleDown.TrickleDown);
      chatSubmit = Ui.Btn("보내기", ChatSubmit, "primary");
      form.Add(chatInput); form.Add(chatSubmit); body.Add(form);
      chatBubble = Ui.Btn("Claude", () => { SetChatMin(false); chatInput.Focus(); }, "chat-bubble"); ui.panels.Add(chatBubble);
      SetChatMin(Lab.Get("lab.chat.min") == "1");
      ChatConnect();
      bench.frameHooks.Add(t => { if (chatRetry > 0 && t > chatRetry) { chatRetry = -1; ChatConnect(); } });
    }
    void SetChatMin(bool min) { Ui.Show(chat, !min); Ui.Show(chatBubble, min); Lab.Set("lab.chat.min", min ? "1" : null); }

    VisualElement ChatAdd(string cls, string rich) {
      var el = Ui.Lbl(rich, "msg " + cls);
      chatLog.Add(el);
      chatScroll.schedule.Execute(() => chatScroll.scrollOffset = new Vector2(0, float.MaxValue)).StartingIn(30);
      return el;
    }
    void SetChatBusy(bool b) {
      chatBusy = b; chatTools = null;
      chat.EnableInClassList("busy", b); chatBubble.EnableInClassList("busy", b);
      chatSubmit.text = b ? "중지" : "보내기"; chatSubmit.EnableInClassList("primary", !b);
    }

    void ChatMessage(JObject m) {
      string t = m["t"].S();
      if (t == "user") ChatAdd("user", Ui.Esc(m["text"].S()));
      if (t == "text") { chatTools = null; ChatAdd("bot", ChatFormat(m["text"].S())); }
      if (t == "tool") {
        // Consecutive actions collapse into one quiet block.
        if (chatTools == null) { chatTools = new VisualElement(); chatTools.AddToClassList("msg"); chatTools.AddToClassList("tools"); chatLog.Add(chatTools); }
        chatTools.Add(Ui.Lbl(Ui.Esc(m["text"].S())));
        chatScroll.schedule.Execute(() => chatScroll.scrollOffset = new Vector2(0, float.MaxValue)).StartingIn(30);
      }
      if (t == "error") ChatAdd("err", Ui.Esc(m["text"].S()));
      if (t == "edited") {
        string files = string.Join(", ", (m["files"] as JArray ?? new JArray()).Values<string>());
        ChatAdd("note", $"코드를 고쳤습니다: {Ui.Esc(files)}" + (m["restart"].B() ? "\n서버 코드가 바뀌어 서버를 다시 시작해야 반영됩니다 (켜진 보드는 꺼집니다)." : "") + (m["reload"].B() ? "\n화면 코드(웹)가 바뀌었습니다. 이 앱(Unity)에는 반영되지 않습니다." : ""));
      }
      if (t == "busy") SetChatBusy(m["busy"].B());
      if (t == "reset") { chatLog.Clear(); chatLog.Add(Ui.Lbl("새 대화를 시작합니다.", "muted")); }
    }

    void ChatConnect() {
      chatFirst = true;
      var ws = chatWs = new WsLink("/chat");
      ws.OnText = s => {
        if (chatWs != ws) return;
        if (chatFirst) { chatFirst = false; foreach (var e in chatLog.Query(className: "msg").ToList()) e.RemoveFromHierarchy(); }
        try { ChatMessage(JObject.Parse(s)); } catch (Exception err) { Debug.LogWarning(err.Message); }
      };
      ws.OnClose = () => { if (chatWs == ws) chatRetry = Lab.Now + 2000; };
    }

    void ChatSubmit() {
      if (chatWs == null || !chatWs.IsOpen) return;
      if (chatBusy) { chatWs.Send("{\"t\":\"stop\"}"); return; }
      string text = chatInput.value.Trim();
      if (text.Length == 0) return;
      chatWs.Send(new JObject { ["t"] = "say", ["text"] = text }.ToString(Newtonsoft.Json.Formatting.None));
      chatInput.value = "";
    }
  }
}
