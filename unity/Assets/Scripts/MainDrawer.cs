// The drawer at the bottom (web/js/main.js "drawer"): a board's debug UART console and the list
// of packets seen on the bench's cables.
using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json.Linq;
using UnityEngine;
using UnityEngine.UIElements;

namespace BoardLab {
  public sealed partial class Main {
    VisualElement drawer, tabConsole, tabPackets, packetRows; Label drawerTitle; Button tabBtnConsole, tabBtnPackets;
    VtView term; WsLink serial; string consoleBoard; bool drawerOn;
    static readonly Dictionary<string, string> ProtoColor = new Dictionary<string, string> { { "ARP", "#fbbf24" }, { "ICMP", "#4ade80" }, { "TCP", "#93c5fd" }, { "UDP", "#c4b5fd" }, { "SSH", "#67e8f9" }, { "DHCP", "#fdba74" }, { "mDNS", "#a3a3a3" }, { "DNS", "#f9a8d4" }, { "HTTP", "#86efac" }, { "iperf3", "#fca5a5" }, { "DDS", "#d8b4fe" }, { "ROS", "#d8b4fe" } };
    static readonly float[] PkW = { 70, 110, 70, 230, 230, 60 };
    static readonly string[] PkHead = { "시각", "케이블", "종류", "보낸 곳", "받는 곳", "크기", "내용" };

    void BuildDrawer() {
      drawer = new VisualElement(); drawer.AddToClassList("drawer"); ui.panels.Add(drawer);
      var tabs = Ui.Box("drawer-tabs");
      tabBtnConsole = Ui.Btn("시리얼 콘솔", () => SetDrawer(true, "console"), "on"); tabBtnPackets = Ui.Btn("패킷", () => SetDrawer(true, "packets"));
      drawerTitle = Ui.Lbl("", "drawer-title");
      tabs.Add(tabBtnConsole); tabs.Add(tabBtnPackets); tabs.Add(drawerTitle); tabs.Add(Ui.Btn("×", () => SetDrawer(false, null), "flat"));
      drawer.Add(tabs);
      tabConsole = new VisualElement(); tabConsole.style.flexGrow = 1;
      term = new VtView(); term.OnData = d => { if (serial != null && serial.IsOpen) serial.Send(d); };
      consoleBoards = Ui.Box("console-boards"); tabConsole.Add(consoleBoards);
      tabConsole.Add(term); consoleEmpty = Ui.Lbl("", "console-empty"); tabConsole.Add(consoleEmpty); drawer.Add(tabConsole);
      tabPackets = new VisualElement(); tabPackets.style.flexGrow = 1;
      var head = Ui.Box("packets-head");
      for (int i = 0; i < PkHead.Length; i++) { var l = Ui.Lbl(PkHead[i], "pk pk-head"); if (i < PkW.Length) l.style.width = PkW[i]; else l.style.flexGrow = 1; head.Add(l); }
      tabPackets.Add(head);
      var sv = new ScrollView(ScrollViewMode.Vertical); sv.style.flexGrow = 1; packetRows = sv.contentContainer; tabPackets.Add(sv);
      drawer.Add(tabPackets);
      Ui.Show(tabPackets, false); Ui.Show(drawer, false);
    }

    VisualElement consoleBoards; Label consoleEmpty; string consoleKey;
    /// Which board the console shows: one button per board.
    void ConsoleBoards() {
      var list = bench.entities.Values.Where(e => e.board != null).ToList();
      string key = consoleBoard + "|" + string.Join(",", list.Select(e => e.id + bench.StateOf(e.id) + (liveInfo.TryGetValue(e.id, out var li) ? li["hostname"].S() : "")));
      if (key == consoleKey) return;
      consoleKey = key; consoleBoards.Clear();
      foreach (var e in list) {
        string id = e.id;
        var b = Ui.Btn("", () => OpenConsole(id), consoleBoard == id ? "on" : null); b.Add(Ui.Box("st-dot " + bench.StateOf(id)));
        b.Add(Ui.Lbl(Ui.Esc(liveInfo.TryGetValue(id, out var li) ? li["hostname"].S(NameOf(e)) : NameOf(e)))); consoleBoards.Add(b);
      }
      Ui.Show(consoleEmpty, consoleBoard == null); Ui.Show(term, consoleBoard != null);
      consoleEmpty.text = list.Count > 0 ? "위에서 보드를 고르면 그 보드의 콘솔이 열립니다. 책상 위 보드를 더블클릭해도 됩니다." : "책상 위에 보드가 없습니다. 왼쪽 부품 선반에서 보드 세트를 놓으세요.";
    }

    void SetDrawer(bool open, string tab) {
      drawerOn = open; Ui.Show(drawer, open); ui.root.EnableInClassList("drawer-open", open);
      if (open) ConsoleBoards(); else ui.view.Focus();          // or the keys would still go to the closed console
      if (tab != null) {
        tabBtnConsole.EnableInClassList("on", tab == "console"); tabBtnPackets.EnableInClassList("on", tab == "packets");
        Ui.Show(tabConsole, tab == "console"); Ui.Show(tabPackets, tab == "packets");
      }
    }

    void OpenConsole(string id, bool again = false) {
      SetDrawer(true, "console");
      bench.entities.TryGetValue(id, out var e);
      drawerTitle.text = $"{e?.board?["short"].S() ?? id} ({id})";
      if (!again && consoleBoard == id && serial != null && serial.IsOpen) { term.Focus(); return; }
      serial?.Close();
      consoleBoard = id; ConsoleBoards();
      term.Reset();
      var ws = serial = new WsLink("/serial/" + id);
      ws.OnBinary = d => { if (serial == ws) term.Write(d); };
      ws.OnOpen = () => { if (bench.StateOf(id) == "off") term.Write("\x1b[90m(보드가 꺼져 있습니다. 전원을 연결하면 여기에 나옵니다)\x1b[0m\r\n"); };
      ws.OnClose = () => { if (serial == ws) term.Write("\r\n\x1b[90m(연결이 끊겼습니다. 서버에 다시 연결되면 이어집니다)\x1b[0m\r\n"); };
      term.Focus();
    }

    string MacName(string mac, string ip = null) {
      if (!string.IsNullOrEmpty(ip)) foreach (var kv in liveInfo) if (kv.Value["ifaces"] is JObject ifs) foreach (var l in ifs.Properties()) if (l.Value is JArray la) foreach (var a in la) if (a.S().Split('/')[0] == ip) return kv.Value["hostname"].S(kv.Key);
      foreach (var kv in bench.status) if (kv.Value["mac"].S() == mac) return liveInfo.TryGetValue(kv.Key, out var li) ? li["hostname"].S(kv.Key) : kv.Key;
      if (mac == "ff:ff:ff:ff:ff:ff") return "모두(브로드캐스트)";
      if (mac.StartsWith("01:00:5e") || mac.StartsWith("33:33")) return "멀티캐스트";
      if (mac.StartsWith("02:52:54")) return "공유기";
      if (mac.StartsWith("52:55:")) return "인터넷 쪽 게이트웨이";
      return mac;
    }

    void AddPackets(JArray links) {
      if (links == null) return;
      string time = DateTime.Now.ToString("HH:mm:ss");
      foreach (var l in links) {
        bench.Pulse(l["cable"].S(), l["ab"].I(), l["ba"].I());
        foreach (var p in l["recent"] as JArray ?? new JArray()) {
          string End(string mac, string ip, string port) => ip.Length > 0 ? $"{MacName(mac, ip)} {ip}{(port.Length > 0 && port != "0" ? ":" + port : "")}" : MacName(mac);
          var row = Ui.Box("packets-row");
          var cells = new[] { time, l["cable"].S(), null, End(p["src"].S(), p["sip"].S(), p["sport"].S()), End(p["dst"].S(), p["dip"].S(), p["dport"].S()), p["len"].S(), p["info"].S() };
          for (int i = 0; i < cells.Length; i++) {
            Label c;
            if (i == 2) { c = Ui.Lbl(Ui.Esc(p["proto"].S()), "proto"); var holder = Ui.Box("pk"); holder.style.width = PkW[2]; if (ColorUtility.TryParseHtmlString(ProtoColor.TryGetValue(p["proto"].S(), out var pc) ? pc : "#cbd5e1", out var col)) c.style.backgroundColor = col; holder.Add(c); row.Add(holder); continue; }
            c = Ui.Lbl(Ui.Esc(cells[i]), "pk"); Ui.UseMono(c);
            if (i < PkW.Length) c.style.width = PkW[i]; else { c.style.flexGrow = 1; c.style.flexShrink = 1; }
            row.Add(c);
          }
          packetRows.Insert(0, row);
        }
      }
      while (packetRows.childCount > 300) packetRows.RemoveAt(packetRows.childCount - 1);
    }
  }
}
