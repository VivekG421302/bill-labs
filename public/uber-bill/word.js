/*
 * Uber receipt -> editable Word (.docx). No libraries: the file is written as plain WordprocessingML.
 *
 * The receipt is drawn on a 952 x 1232 px sheet (see the CSS in index.html). Every size here is that
 * pixel value times K, so the Word page matches the on-screen / PDF receipt: A4, two pages, real text
 * (editable), the logo, icons and route map as pictures.
 *
 *   UberDocx.build(model) -> Uint8Array (.docx)
 *
 * The page (index.html) turns one receipt into the plain `model` object below, so the wording, dates,
 * money formatting and links come from exactly the same code as the PDF.
 */
(function () {
  "use strict";

  var K = 595.28 / 952;                                   // sheet px -> PDF points
  var tw = function (px) { return Math.round(px * K * 20); };      // px -> twips
  var emu = function (px) { return Math.round(px * K * 12700); };  // px -> EMU
  var hp = function (px) { return Math.max(2, Math.round(px * K * 2)); }; // px -> half-points
  var PAGE_W = 11906, PAGE_H = 16838;                     // A4 in twips
  var SIDE = 68, TEXT_W = 816;                            // side margin and text width, px
  var FONT = "Arial";
  var GREY = "6B6B6B", RULE = "EBEBEB";

  var esc = function (s) {
    return String(s == null ? "" : s)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  };

  /* ---------------------------------------------------------------- text measuring (to know how many lines wrap) */
  var cv = null;
  function lines(text, px, bold, maxPx) {
    text = String(text == null ? "" : text);
    if (!text) return 0;
    if (!cv) cv = document.createElement("canvas").getContext("2d");
    cv.font = (bold ? "bold " : "") + px + "px " + FONT + ", Helvetica, sans-serif";
    var n = 0;
    text.split(/\r?\n/).forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean), cur = "";
      if (!words.length) { n++; return; }
      n++;
      words.forEach(function (w) {
        var t = cur ? cur + " " + w : w;
        if (cur && cv.measureText(t).width > maxPx) { n++; cur = w; } else cur = t;
      });
    });
    return n;
  }

  /* ---------------------------------------------------------------- runs, paragraphs */
  // o: { sz (px), b, color, u, tab, br, font }
  function run(text, o) {
    o = o || {};
    var rpr = "<w:rFonts w:ascii=\"" + (o.font || FONT) + "\" w:hAnsi=\"" + (o.font || FONT) + "\" w:cs=\"" + (o.font || FONT) + "\" w:eastAsia=\"" + (o.font || FONT) + "\"/>"
      + (o.b ? "<w:b/><w:bCs/>" : "")
      + (o.color ? "<w:color w:val=\"" + o.color + "\"/>" : "")
      + (o.sz ? "<w:sz w:val=\"" + hp(o.sz) + "\"/><w:szCs w:val=\"" + hp(o.sz) + "\"/>" : "")
      + (o.u ? "<w:u w:val=\"single\"/>" : "");
    var parts = String(text == null ? "" : text).split(/\r?\n/);
    var body = parts.map(function (t, i) {
      return (i ? "<w:br/>" : "") + (t === "" ? "" : "<w:t xml:space=\"preserve\">" + esc(t) + "</w:t>");
    }).join("");
    if (o.tab) body = "<w:tab/>" + body;
    return "<w:r><w:rPr>" + rpr + "</w:rPr>" + body + "</w:r>";
  }

  // o: { jc, before, after, line (px, exact) | auto, indL, indR, tab (px right tab), border:{top,bottom,left}, pb, frame, rsz }
  function para(runs, o) {
    o = o || {};
    var p = "";
    if (o.pb) p += "<w:pageBreakBefore/>";
    if (o.frame) p += "<w:framePr w:w=\"" + tw(o.frame.w) + "\" w:hRule=\"auto\" w:hAnchor=\"page\" w:vAnchor=\"page\" w:x=\"" + tw(o.frame.x) + "\" w:y=\"" + tw(o.frame.y) + "\" w:wrap=\"around\"/>";
    if (o.border) {
      var b = o.border, one = function (n, v) { return v ? "<w:" + n + " w:val=\"single\" w:sz=\"" + v.sz + "\" w:space=\"" + (v.space || 0) + "\" w:color=\"" + v.color + "\"/>" : ""; };
      p += "<w:pBdr>" + one("top", b.top) + one("left", b.left) + one("bottom", b.bottom) + "</w:pBdr>";
    }
    if (o.tab != null) p += "<w:tabs><w:tab w:val=\"right\" w:pos=\"" + tw(o.tab) + "\"/></w:tabs>";
    p += "<w:spacing w:before=\"" + tw(o.before || 0) + "\" w:after=\"" + tw(o.after || 0) + "\""
      + (o.line ? " w:line=\"" + tw(o.line) + "\" w:lineRule=\"exact\"" : " w:line=\"240\" w:lineRule=\"auto\"") + "/>";
    if (o.indL || o.indR) p += "<w:ind w:left=\"" + tw(o.indL || 0) + "\" w:right=\"" + tw(o.indR || 0) + "\"/>";
    if (o.jc) p += "<w:jc w:val=\"" + o.jc + "\"/>";
    if (o.rsz) p += "<w:rPr><w:sz w:val=\"" + o.rsz + "\"/><w:szCs w:val=\"" + o.rsz + "\"/></w:rPr>";
    return "<w:p><w:pPr>" + p + "</w:pPr>" + (runs || "") + "</w:p>";
  }
  var gap = function (px) { return para("", { line: px, rsz: 2 }); };          // blank spacer of exact height
  var hr = function () { return para("", { line: 1, rsz: 2, border: { top: { sz: 4, color: RULE } } }); };

  /* ---------------------------------------------------------------- tables */
  var NB = "<w:tcBorders><w:top w:val=\"nil\"/><w:left w:val=\"nil\"/><w:bottom w:val=\"nil\"/><w:right w:val=\"nil\"/></w:tcBorders>";
  // cols: [px widths]; rows: [{h (px), rule, cells:[{w, xml, v, borders, mar:{l,r}}]}]
  function table(cols, rows, opt) {
    opt = opt || {};
    var total = cols.reduce(function (a, b) { return a + b; }, 0);
    var x = "<w:tbl><w:tblPr><w:tblW w:w=\"" + tw(total) + "\" w:type=\"dxa\"/>"
      + (opt.indent ? "<w:tblInd w:w=\"" + tw(opt.indent) + "\" w:type=\"dxa\"/>" : "")
      + "<w:tblLayout w:type=\"fixed\"/>"
      + "<w:tblCellMar><w:top w:w=\"0\" w:type=\"dxa\"/><w:left w:w=\"0\" w:type=\"dxa\"/><w:bottom w:w=\"0\" w:type=\"dxa\"/><w:right w:w=\"0\" w:type=\"dxa\"/></w:tblCellMar>"
      + "</w:tblPr><w:tblGrid>" + cols.map(function (c) { return "<w:gridCol w:w=\"" + tw(c) + "\"/>"; }).join("") + "</w:tblGrid>";
    rows.forEach(function (r) {
      x += "<w:tr><w:trPr><w:cantSplit/>" + (r.h ? "<w:trHeight w:val=\"" + tw(r.h) + "\" w:hRule=\"" + (r.rule || "atLeast") + "\"/>" : "") + "</w:trPr>";
      r.cells.forEach(function (c) {
        var mar = c.mar ? "<w:tcMar><w:left w:w=\"" + tw(c.mar.l || 0) + "\" w:type=\"dxa\"/><w:right w:w=\"" + tw(c.mar.r || 0) + "\" w:type=\"dxa\"/></w:tcMar>" : "";
        x += "<w:tc><w:tcPr><w:tcW w:w=\"" + tw(c.w) + "\" w:type=\"dxa\"/>" + (c.borders || NB) + mar
          + "<w:vAlign w:val=\"" + (c.v || "top") + "\"/></w:tcPr>" + (c.xml || para("", { line: 1, rsz: 2 })) + "</w:tc>";
      });
      x += "</w:tr>";
    });
    return x + "</w:tbl>";
  }
  var bottomRule = function (color, sz) {
    return "<w:tcBorders><w:top w:val=\"nil\"/><w:left w:val=\"nil\"/><w:bottom w:val=\"single\" w:sz=\"" + (sz || 4) + "\" w:space=\"0\" w:color=\"" + color + "\"/><w:right w:val=\"nil\"/></w:tcBorders>";
  };
  var allRule = function (color) {
    var s = "w:val=\"single\" w:sz=\"6\" w:space=\"0\" w:color=\"" + color + "\"";
    return "<w:tcBorders><w:top " + s + "/><w:left " + s + "/><w:bottom " + s + "/><w:right " + s + "/></w:tcBorders>";
  };

  /* ---------------------------------------------------------------- the package */
  function build(m) {
    var media = [], rels = [], nextId = 1, docPr = 1;
    function addMedia(img) {                                   // img: {bytes, type:'png'|'jpeg'}
      var n = media.length + 1, name = "image" + n + "." + (img.type === "jpeg" ? "jpeg" : "png"), id = "rIdM" + n;
      media.push({ name: "word/media/" + name, data: img.bytes });
      rels.push("<Relationship Id=\"" + id + "\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/" + name + "\"/>");
      return id;
    }
    function addLink(url) {
      var id = "rIdL" + (nextId++);
      rels.push("<Relationship Id=\"" + id + "\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink\" Target=\"" + esc(url) + "\" TargetMode=\"External\"/>");
      return id;
    }
    var NS_DRAW = "xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"";
    function pic(id, wPx, hPx, nm) {
      return "<a:graphic " + NS_DRAW + "><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">"
        + "<pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:nvPicPr><pic:cNvPr id=\"" + docPr + "\" name=\"" + nm + "\"/><pic:cNvPicPr/></pic:nvPicPr>"
        + "<pic:blipFill><a:blip r:embed=\"" + id + "\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>"
        + "<pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"" + emu(wPx) + "\" cy=\"" + emu(hPx) + "\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>";
    }
    // A picture on the text line.
    function inline(img, wPx, hPx, name, link) {
      var d = docPr++, id = addMedia(img);
      var x = "<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"" + emu(wPx) + "\" cy=\"" + emu(hPx) + "\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/>"
        + "<wp:docPr id=\"" + d + "\" name=\"" + esc(name) + "\" descr=\"\"/><wp:cNvGraphicFramePr/>" + pic(id, wPx, hPx, name) + "</wp:inline></w:drawing></w:r>";
      return link ? "<w:hyperlink r:id=\"" + addLink(link) + "\">" + x + "</w:hyperlink>" : x;
    }
    // A picture fixed on the page (the logo), so it never pushes the text around.
    function floating(img, wPx, hPx, xPx, yPx, name) {
      var d = docPr++, id = addMedia(img);
      return "<w:r><w:drawing><wp:anchor distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\" simplePos=\"0\" relativeHeight=\"" + (d + 10) + "\" behindDoc=\"0\" locked=\"0\" layoutInCell=\"1\" allowOverlap=\"1\">"
        + "<wp:simplePos x=\"0\" y=\"0\"/><wp:positionH relativeFrom=\"page\"><wp:posOffset>" + emu(xPx) + "</wp:posOffset></wp:positionH>"
        + "<wp:positionV relativeFrom=\"page\"><wp:posOffset>" + emu(yPx) + "</wp:posOffset></wp:positionV>"
        + "<wp:extent cx=\"" + emu(wPx) + "\" cy=\"" + emu(hPx) + "\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/><wp:wrapNone/>"
        + "<wp:docPr id=\"" + d + "\" name=\"" + esc(name) + "\" descr=\"\"/><wp:cNvGraphicFramePr/>" + pic(id, wPx, hPx, name) + "</wp:anchor></w:drawing></w:r>";
    }
    var link = function (text, url, o) {
      o = o || {};
      return url ? "<w:hyperlink r:id=\"" + addLink(url) + "\">" + run(text, { sz: o.sz, b: o.b, u: true, color: "000000" }) + "</w:hyperlink>" : run(text, { sz: o.sz, b: o.b, u: o.u });
    };

    var body = "";

    /* ============================ page 1 ============================ */
    var logoRun = m.logo ? floating(m.logo, m.logo.w, m.logo.h, SIDE + m.logo.x, 56 + m.logo.y, "Logo") : "";
    // top block: 110 px (the logo is anchored to the page; the date sits at the top right)
    body += para(logoRun, { line: 42, rsz: 2 });
    if (!m.logo && m.brandText) body += para(run(m.brandText, { sz: 36, b: true }), { line: 40, frame: { w: 560, x: SIDE, y: 42 } });
    body += para(run(m.dateLine, { sz: 15, color: "666666" }) + run("\n" + m.timeLine, { sz: 15, color: "666666" }), { jc: "right", line: 19, indR: 18 });
    body += gap(30);
    body += para(run(m.title, { sz: 48, b: true }), { line: 56 });
    body += para(run(m.subtitle, { sz: 20, color: "222222" }), { line: 26, before: 2, after: 13 });
    body += hr();
    body += para(run("Total", { sz: 36, b: true }) + run(m.total, { sz: 38, b: true, tab: true }), { line: 46, before: 29, after: 20, tab: TEXT_W });
    body += hr();
    var qRun = m.icons.q ? run("  ", { sz: 6 }) + inline(m.icons.q, 18, 18, "Booking fee info", m.feeUrl) : "";
    body += para(run(m.feeLabel, { sz: 19 }) + qRun + run(m.fee, { sz: 19, tab: true }), { line: 26, before: 35, after: 15, tab: TEXT_W });
    body += para(run(m.fareLabel, { sz: 19 }) + run(m.fare, { sz: 19, tab: true }), { line: 26, before: 15, after: 19, tab: TEXT_W });
    body += hr();
    body += para(run("Payments", { sz: 26, b: true }), { line: 58, before: 2, after: 4 });

    // payment row (101 px): icon | method + date | amount
    body += table([58, TEXT_W - 58 - 200, 200], [{
      h: 101, rule: "exact",
      cells: [
        { w: 58, xml: para(inline(m.icons.cash, 36, 26.4, "Cash"), { before: 33, rsz: 2 }) },
        { w: TEXT_W - 58 - 200, xml: para(run(m.payMethod, { sz: 19 }), { line: 22, before: 22 }) + para(run(m.payDate, { sz: 16, color: GREY }), { line: 18, before: 2 }) },
        { w: 200, xml: para(run(m.pay, { sz: 19 }), { jc: "right", line: 22, before: 22 }) },
      ],
    }]);
    body += hr();
    var noteN = lines(m.notice, 15, false, TEXT_W);
    body += para(run(m.notice, { sz: 15, color: GREY }), { line: 24, before: 18, after: Math.max(18, 82 - 18 - 24 * Math.max(1, noteN)) });
    body += hr();
    body += para(run("Trip details", { sz: 26, b: true }), { line: 48, before: 32, after: 21 });
    var tripCols = [82, TEXT_W - 82 - 240, 240];
    body += table(tripCols, [{
      cells: [
        { w: 82, xml: para(inline(m.icons.car, 56, 35, "Car"), { before: 6, rsz: 2 }) },
        { w: tripCols[1], borders: bottomRule(RULE), xml: para(run(m.vehicle, { sz: 19 }), { line: 22 }) + para(run(m.tripInfo, { sz: 16, color: GREY }), { line: 18, before: 2, after: 16 }) },
        { w: 240, borders: bottomRule(RULE), xml: para(run("License Plate:", { sz: 19 }), { jc: "right", line: 22 }) + para(run(m.plate, { sz: 16, color: GREY }), { jc: "right", line: 18, before: 2, after: 16 }) },
      ],
    }]);
    if (m.footer) body += para(run(m.footer, { sz: 12, color: "777777" }), { jc: "center", line: 16, frame: { w: TEXT_W, x: SIDE, y: 1232 - 28 - 16 } });
    body += para("", { line: 1, rsz: 2 });

    /* ============================ page 2 ============================ */
    body += para("", { pb: true, line: 43, rsz: 2 });

    // timeline (left) + map (right), 420 px high
    var TL = 380, MAPW = 408, MAPH = 417, SP = TW_GAP();
    function TW_GAP() { return TEXT_W - 380 - 408; }
    var tx = 316;                                              // text width beside the dots (380 - 64)
    function stop(timeTxt, addr, first) {
      var n = Math.max(1, lines(addr, 15, false, tx));
      var h = 22 + 3 + 23 * n, half = Math.max(0, h / 2 - 9);
      var railP = function (px) { return para("", { line: Math.max(1, px), rsz: 2, indL: 28.5, border: { left: { sz: 18, color: "000000" } } }); };
      var dotXml = first
        ? gap(half) + para(inline(m.icons.dotA, 18, 18, "Pick-up"), { indL: 18, rsz: 2 }) + railP(h - half - 18)
        : railP(half) + para(inline(m.icons.dotB, 18, 18, "Drop-off"), { indL: 18, rsz: 2 });
      return {
        h: h, dot: dotXml,
        text: para(run(timeTxt, { sz: 19 }), { line: 22 }) + para(run(addr, { sz: 15, color: GREY }), { line: 23, before: 3 }),
      };
    }
    var A = stop(m.pTime, m.pAddr, true), B = stop(m.dTime, m.dAddr, false);
    var tl = table([64, tx], [
      { h: A.h, cells: [{ w: 64, xml: A.dot }, { w: tx, xml: A.text }] },
      { h: 30, rule: "exact", cells: [{ w: 64, xml: para("", { line: 30, rsz: 2, indL: 28.5, border: { left: { sz: 18, color: "000000" } } }) }, { w: tx, xml: para("", { line: 30, rsz: 2 }) }] },
      { h: B.h, cells: [{ w: 64, xml: B.dot }, { w: tx, xml: B.text }] },
    ]);
    var mapXml = m.map
      ? para(inline(m.map, MAPW, MAPH, "Route map"), { rsz: 2 })
      : para(run(m.mapText || "Route map", { sz: 14, color: "8A93A0" }), { jc: "center", before: MAPH / 2 - 10 });
    body += table([TL, SP, MAPW], [{
      h: 420, rule: "exact",
      cells: [
        { w: TL, xml: gap(12) + tl + para("", { line: 1, rsz: 2 }) },
        { w: SP, xml: para("", { line: 1, rsz: 2 }) },
        { w: MAPW, xml: mapXml, borders: m.map ? NB : "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"E9EDF2\"/>" },
      ],
    }]);
    body += gap(20);

    // driver box (64 px)
    body += table([TEXT_W], [{
      h: 64, rule: "exact",
      cells: [{ w: TEXT_W, v: "center", borders: allRule("E2E2E2"), mar: { l: 20, r: 20 },
        xml: para(run("You rode with " + m.driver, { sz: 19 }) + run(m.rating + " \u2605", { sz: 19, tab: true }), { line: 22, tab: TEXT_W - 40 }) }],
    }]);
    // history row (62 px) with a rule underneath
    body += para(run(m.histQ, { sz: 19 }) + "<w:r><w:tab/></w:r>" + link(m.histLink, m.histUrl, { sz: 19 }), {
      line: 22, before: 20, after: 0, tab: TEXT_W, border: { bottom: { sz: 4, color: "E8E8E8", space: 12 } },
    });
    if (m.footer) body += para(run(m.footer, { sz: 12, color: "777777" }), { jc: "center", line: 16, frame: { w: TEXT_W, x: SIDE, y: 1232 - 28 - 16 } });
    body += para("", { line: 1, rsz: 2 });

    /* ============================ package parts ============================ */
    var NS = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\"";
    var sect = "<w:sectPr><w:pgSz w:w=\"" + PAGE_W + "\" w:h=\"" + PAGE_H + "\"/>"
      + "<w:pgMar w:top=\"0\" w:right=\"" + tw(SIDE) + "\" w:bottom=\"0\" w:left=\"" + tw(SIDE) + "\" w:header=\"0\" w:footer=\"0\" w:gutter=\"0\"/></w:sectPr>";
    var document = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document " + NS + "><w:body>" + body + sect + "</w:body></w:document>";

    var styles = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:styles xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">"
      + "<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"" + FONT + "\" w:hAnsi=\"" + FONT + "\" w:cs=\"" + FONT + "\" w:eastAsia=\"" + FONT + "\"/><w:color w:val=\"000000\"/><w:sz w:val=\"24\"/><w:szCs w:val=\"24\"/><w:lang w:val=\"en-IN\"/></w:rPr></w:rPrDefault>"
      + "<w:pPrDefault><w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults>"
      + "<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/><w:qFormat/></w:style>"
      + "<w:style w:type=\"table\" w:default=\"1\" w:styleId=\"TableNormal\"><w:name w:val=\"Normal Table\"/><w:uiPriority w:val=\"99\"/><w:semiHidden/><w:tblPr><w:tblInd w:w=\"0\" w:type=\"dxa\"/><w:tblCellMar><w:top w:w=\"0\" w:type=\"dxa\"/><w:left w:w=\"0\" w:type=\"dxa\"/><w:bottom w:w=\"0\" w:type=\"dxa\"/><w:right w:w=\"0\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr></w:style>"
      + "</w:styles>";

    var docRels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
      + "<Relationship Id=\"rIdS\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/>" + rels.join("") + "</Relationships>";
    var rootRels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
      + "<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/>"
      + "<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/></Relationships>";
    var types = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">"
      + "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/>"
      + "<Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"jpeg\" ContentType=\"image/jpeg\"/>"
      + "<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>"
      + "<Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>"
      + "<Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/></Types>";
    var core = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:dcterms=\"http://purl.org/dc/terms/\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\">"
      + "<dc:title>" + esc(m.docTitle || "Uber receipt") + "</dc:title><dc:creator>Bill Labs</dc:creator></cp:coreProperties>";

    var enc = new TextEncoder();
    var files = [
      { name: "[Content_Types].xml", data: enc.encode(types) },
      { name: "_rels/.rels", data: enc.encode(rootRels) },
      { name: "docProps/core.xml", data: enc.encode(core) },
      { name: "word/document.xml", data: enc.encode(document) },
      { name: "word/styles.xml", data: enc.encode(styles) },
      { name: "word/_rels/document.xml.rels", data: enc.encode(docRels) },
    ].concat(media);
    return files;                                              // the page zips them (makeZip)
  }

  window.UberDocx = { build: build };
})();
