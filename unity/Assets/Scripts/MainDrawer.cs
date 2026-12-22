// The drawer at the bottom (web/js/main.js "drawer"): a board's debug UART console and the list
// of packets seen on the bench's cables.
using System;
using System.Collections.Generic;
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
      tabConsole.Add(term); drawer.Add(tabConsole);
      tabPackets = new VisualElement(); tabPackets.style.flexGrow = 1;
      var head = Ui.Box("packets-head");
      for (int i = 0; i < PkHead.Length; i++) { var l = Ui.Lbl(PkHead[i], "pk pk-head"); if (i < PkW.Length) l.style.width = PkW[i]; else l.style.flexGrow = 1; head.Add(l); }
      tabPackets.Add(head);
      var sv = new ScrollView(ScrollViewMode.Vertical); sv.style.flexGrow = 1; packetRows = sv.contentContainer; tabPackets.Add(sv);
      drawer.Add(tabPackets);
      Ui.Show(tabPackets, false); Ui.Show(drawer, false);
    }

    void SetDrawer(bool open, string tab) {
      drawerOn = open; Ui.Show(drawer, open);
      if (tab != null) {
        tabBtnConsole.EnableInClassList("on", tab == "console"); tabBtnPackets.EnableInClassList("on", tab == "packets");
        Ui.Show(tabConsole, tab == "console"); Ui.Show(tabPackets, tab == "packets");
      }
    }

    void OpenConsole(string id) {
      SetDrawer(true, "console");
      bench.entities.TryGetValue(id, out var e);
      drawerTitle.text = $"{e?.board?["short"].S() ?? id} ({id}) 디버그 UART";
      if (consoleBoard == id && serial != null && serial.IsOpen) { term.Focus(); return; }
      serial?.Close();
      consoleBoard = id;
      term.Reset();
      var ws = serial = new WsLink("/serial/" + id);
      ws.OnBinary = d => { if (serial == ws) term.Write(d); };
      ws.OnOpen = () => { if (bench.StateOf(id) == "off") term.Write("\x1b[90m(보드가 꺼져 있습니다. 전원을 연결하면 여기에 나옵니다)\x1b[0m\r\n"); };
      term.Focus();
    }

    string MacName(string mac) {
      foreach (var kv in bench.status) if (kv.Value["mac"].S() == mac) return liveInfo.TryGetValue(kv.Key, out var li) ? li["hostname"].S(kv.Key) : kv.Key;
      if (mac == "ff:ff:ff:ff:ff:ff") return "모두(브로드캐스트)";
      if (mac.StartsWith("01:00:5e") || mac.StartsWith("33:33")) return "멀티캐스트";
      if (mac.StartsWith("02:52:54")) return "공유기";
      return mac;
    }

    void AddPackets(JArray links) {
      if (links == null) return;
      string time = DateTime.Now.ToString("HH:mm:ss");
      foreach (var l in links) {
        bench.Pulse(l["cable"].S(), l["ab"].I(), l["ba"].I());
        foreach (var p in l["recent"] as JArray ?? new JArray()) {
          string End(string mac, string ip, string port) => ip.Length > 0 ? $"{MacName(mac)} {ip}{(port.Length > 0 && port != "0" ? ":" + port : "")}" : MacName(mac);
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
