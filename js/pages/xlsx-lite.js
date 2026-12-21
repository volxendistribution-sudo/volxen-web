(function () {
    "use strict";

    var STYLE_IDS = {
        title: 1,
        subtitle: 2,
        kpiLabel: 3,
        kpiMoney: 4,
        kpiInt: 5,
        kpiText: 6,
        tableHeader: 7,
        text: 8,
        center: 9,
        money: 10,
        diff: 11,
        section: 12,
        footer: 13
    };

    var crcTable = (function () {
        var table = [];
        for (var n = 0; n < 256; n += 1) {
            var value = n;
            for (var k = 0; k < 8; k += 1) {
                value = (value & 1) ? (0xEDB88320 ^ (value >>> 1)) : (value >>> 1);
            }
            table[n] = value >>> 0;
        }
        return table;
    })();

    function crc32(bytes) {
        var crc = 0xFFFFFFFF;
        for (var i = 0; i < bytes.length; i += 1) {
            crc = crcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
        }
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    function utf8(value) {
        if (typeof TextEncoder === "function") return new TextEncoder().encode(String(value));
        var encoded = unescape(encodeURIComponent(String(value)));
        var bytes = new Uint8Array(encoded.length);
        for (var i = 0; i < encoded.length; i += 1) bytes[i] = encoded.charCodeAt(i);
        return bytes;
    }

    function concat(parts) {
        var total = 0;
        parts.forEach(function (part) { total += part.length; });
        var result = new Uint8Array(total);
        var offset = 0;
        parts.forEach(function (part) {
            result.set(part, offset);
            offset += part.length;
        });
        return result;
    }

    function buildZip(files) {
        var localParts = [];
        var centralParts = [];
        var offset = 0;
        var now = new Date();
        var time = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((Math.floor(now.getSeconds() / 2)) & 31);
        var date = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

        files.forEach(function (file) {
            var nameBytes = utf8(file.name);
            var data = typeof file.data === "string" ? utf8(file.data) : file.data;
            var crc = crc32(data);
            var local = new Uint8Array(30 + nameBytes.length);
            var localView = new DataView(local.buffer);
            localView.setUint32(0, 0x04034b50, true);
            localView.setUint16(4, 20, true);
            localView.setUint16(6, 0x0800, true);
            localView.setUint16(8, 0, true);
            localView.setUint16(10, time, true);
            localView.setUint16(12, date, true);
            localView.setUint32(14, crc, true);
            localView.setUint32(18, data.length, true);
            localView.setUint32(22, data.length, true);
            localView.setUint16(26, nameBytes.length, true);
            localView.setUint16(28, 0, true);
            local.set(nameBytes, 30);
            localParts.push(local, data);

            var central = new Uint8Array(46 + nameBytes.length);
            var centralView = new DataView(central.buffer);
            centralView.setUint32(0, 0x02014b50, true);
            centralView.setUint16(4, 20, true);
            centralView.setUint16(6, 20, true);
            centralView.setUint16(8, 0x0800, true);
            centralView.setUint16(10, 0, true);
            centralView.setUint16(12, time, true);
            centralView.setUint16(14, date, true);
            centralView.setUint32(16, crc, true);
            centralView.setUint32(20, data.length, true);
            centralView.setUint32(24, data.length, true);
            centralView.setUint16(28, nameBytes.length, true);
            centralView.setUint16(30, 0, true);
            centralView.setUint16(32, 0, true);
            centralView.setUint16(34, 0, true);
            centralView.setUint16(36, 0, true);
            centralView.setUint32(38, 0, true);
            centralView.setUint32(42, offset, true);
            central.set(nameBytes, 46);
            centralParts.push(central);

            offset += local.length + data.length;
        });

        var centralSize = centralParts.reduce(function (sum, part) { return sum + part.length; }, 0);
        var end = new Uint8Array(22);
        var endView = new DataView(end.buffer);
        endView.setUint32(0, 0x06054b50, true);
        endView.setUint16(4, 0, true);
        endView.setUint16(6, 0, true);
        endView.setUint16(8, files.length, true);
        endView.setUint16(10, files.length, true);
        endView.setUint32(12, centralSize, true);
        endView.setUint32(16, offset, true);
        endView.setUint16(20, 0, true);

        return concat(localParts.concat(centralParts, [end]));
    }

    function xmlEscape(value) {
        return String(value == null ? "" : value)
            .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&apos;")
            .replace(/\r\n|\r|\n/g, "&#10;");
    }

    function colName(index) {
        var result = "";
        var current = index;
        while (current > 0) {
            var remainder = (current - 1) % 26;
            result = String.fromCharCode(65 + remainder) + result;
            current = Math.floor((current - 1) / 26);
        }
        return result;
    }

    function styleId(style) {
        if (typeof style === "number") return style;
        if (typeof style === "string" && Object.prototype.hasOwnProperty.call(STYLE_IDS, style)) return STYLE_IDS[style];
        return 0;
    }

    function safeSheetName(value) {
        var name = String(value == null ? "Resumen" : value).replace(/[\[\]:*?/\\]/g, " ").trim().slice(0, 31);
        return name || "Resumen";
    }

    function stylesXml() {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
            '<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts>' +
            '<fonts count="8">' +
                '<font><sz val="10"/><color rgb="FF1E1D1B"/><name val="Calibri"/></font>' +
                '<font><b/><sz val="18"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
                '<font><sz val="9"/><color rgb="FFE8DFCD"/><name val="Calibri"/></font>' +
                '<font><b/><sz val="8"/><color rgb="FF5A5449"/><name val="Calibri"/></font>' +
                '<font><b/><sz val="16"/><color rgb="FF2E4A3F"/><name val="Calibri"/></font>' +
                '<font><b/><sz val="9"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
                '<font><b/><sz val="11"/><color rgb="FF2E4A3F"/><name val="Calibri"/></font>' +
                '<font><i/><sz val="8"/><color rgb="FF77736C"/><name val="Calibri"/></font>' +
            '</fonts>' +
            '<fills count="4">' +
                '<fill><patternFill patternType="none"/></fill>' +
                '<fill><patternFill patternType="gray125"/></fill>' +
                '<fill><patternFill patternType="solid"><fgColor rgb="FF2E4A3F"/><bgColor indexed="64"/></patternFill></fill>' +
                '<fill><patternFill patternType="solid"><fgColor rgb="FFF7F2E8"/><bgColor indexed="64"/></patternFill></fill>' +
            '</fills>' +
            '<borders count="3">' +
                '<border><left/><right/><top/><bottom/><diagonal/></border>' +
                '<border><left/><right/><top/><bottom style="thin"><color rgb="FFE6E0D4"/></bottom><diagonal/></border>' +
                '<border><left/><right/><top/><bottom style="thin"><color rgb="FFC8A165"/></bottom><diagonal/></border>' +
            '</borders>' +
            '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
            '<cellXfs count="14">' +
                '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
                '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>' +
                '<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>' +
                '<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>' +
                '<xf numFmtId="164" fontId="4" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>' +
                '<xf numFmtId="1" fontId="4" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>' +
                '<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>' +
                '<xf numFmtId="0" fontId="5" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1" indent="1"/></xf>' +
                '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>' +
                '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
                '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
                '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
                '<xf numFmtId="0" fontId="6" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>' +
                '<xf numFmtId="0" fontId="7" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>' +
            '</cellXfs>' +
            '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
            '</styleSheet>';
    }

    function sheetXml(sheet) {
        var rows = Array.isArray(sheet.rows) ? sheet.rows : [];
        var merges = Array.isArray(sheet.merges) ? sheet.merges : [];
        var maxRow = 1;
        var maxCol = 1;
        var rowXml = [];

        rows.forEach(function (row, rowIndex) {
            var normalized = Array.isArray(row) ? { cells: row } : (row || {});
            var cells = Array.isArray(normalized.cells) ? normalized.cells : [];
            var rowNumber = rowIndex + 1;
            var cellsXml = [];
            cells.forEach(function (cell, colIndex) {
                if (cell == null) return;
                var value = (typeof cell === "object" && !Array.isArray(cell)) ? cell.v : cell;
                var style = (typeof cell === "object" && !Array.isArray(cell)) ? cell.s : undefined;
                var explicitType = (typeof cell === "object" && !Array.isArray(cell)) ? cell.t : undefined;
                var hasStyle = style !== undefined && style !== null;
                var isBlank = value === undefined || value === null || value === "";
                if (isBlank && !hasStyle) return;
                var column = colIndex + 1;
                maxRow = Math.max(maxRow, rowNumber);
                maxCol = Math.max(maxCol, column);
                var ref = colName(column) + rowNumber;
                var id = styleId(style);
                if (isBlank) {
                    cellsXml.push('<c r="' + ref + '"' + (id ? ' s="' + id + '"' : "") + '/>');
                    return;
                }
                var isNumber = explicitType === "n" || (explicitType !== "s" && typeof value === "number" && Number.isFinite(value));
                if (isNumber) {
                    cellsXml.push('<c r="' + ref + '"' + (id ? ' s="' + id + '"' : "") + '><v>' + String(Number(value)) + '</v></c>');
                } else {
                    cellsXml.push('<c r="' + ref + '"' + (id ? ' s="' + id + '"' : "") + ' t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(value) + '</t></is></c>');
                }
            });
            if (!cellsXml.length && !normalized.height) return;
            var attrs = ' r="' + rowNumber + '"';
            if (normalized.height) attrs += ' ht="' + Number(normalized.height) + '" customHeight="1"';
            rowXml.push('<row' + attrs + '>' + cellsXml.join("") + '</row>');
        });

        var cols = Array.isArray(sheet.cols) ? sheet.cols : [];
        var colsXml = cols.length
            ? '<cols>' + cols.map(function (width, index) {
                return '<col min="' + (index + 1) + '" max="' + (index + 1) + '" width="' + Number(width) + '" customWidth="1"/>';
            }).join("") + '</cols>'
            : "";

        var freeze = sheet.freeze && Number(sheet.freeze.rows) > 0
            ? '<pane ySplit="' + Number(sheet.freeze.rows) + '" topLeftCell="A' + (Number(sheet.freeze.rows) + 1) + '" activePane="bottomLeft" state="frozen"/>'
            : "";
        var autoFilter = sheet.autoFilter ? '<autoFilter ref="' + xmlEscape(sheet.autoFilter) + '"/>' : "";
        var mergesXml = merges.length
            ? '<mergeCells count="' + merges.length + '">' + merges.map(function (ref) {
                return '<mergeCell ref="' + xmlEscape(ref) + '"/>';
            }).join("") + '</mergeCells>'
            : "";

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
            '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
            '<dimension ref="A1:' + colName(maxCol) + maxRow + '"/>' +
            '<sheetViews><sheetView workbookViewId="0" showGridLines="0">' + freeze +
                '<selection pane="' + (freeze ? "bottomLeft" : "topLeft") + '" activeCell="A1" sqref="A1"/>' +
            '</sheetView></sheetViews>' +
            '<sheetFormatPr defaultRowHeight="18"/>' +
            colsXml +
            '<sheetData>' + rowXml.join("") + '</sheetData>' +
            autoFilter +
            mergesXml +
            '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>' +
            '</worksheet>';
    }

    function workbookFiles(sheet) {
        var name = safeSheetName(sheet.name);
        var now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
        var files = [
            {
                name: "[Content_Types].xml",
                data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
                    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
                    '<Default Extension="xml" ContentType="application/xml"/>' +
                    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
                    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
                    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
                    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
                    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
                    '</Types>'
            },
            {
                name: "_rels/.rels",
                data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
                    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
                    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
                    '</Relationships>'
            },
            {
                name: "docProps/core.xml",
                data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
                    '<dc:title>VOLXEN</dc:title><dc:creator>VOLXEN</dc:creator><cp:lastModifiedBy>VOLXEN</cp:lastModifiedBy>' +
                    '<dcterms:created xsi:type="dcterms:W3CDTF">' + now + '</dcterms:created>' +
                    '<dcterms:modified xsi:type="dcterms:W3CDTF">' + now + '</dcterms:modified>' +
                    '</cp:coreProperties>'
            },
            {
                name: "docProps/app.xml",
                data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
                    '<Application>VOLXEN</Application>' +
                    '</Properties>'
            },
            {
                name: "xl/workbook.xml",
                data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
                    '<sheets><sheet name="' + xmlEscape(name) + '" sheetId="1" r:id="rId1"/></sheets>' +
                    '</workbook>'
            },
            {
                name: "xl/_rels/workbook.xml.rels",
                data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
                    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
                    '</Relationships>'
            },
            { name: "xl/styles.xml", data: stylesXml() },
            { name: "xl/worksheets/sheet1.xml", data: sheetXml(sheet) }
        ];
        return files;
    }

    function build(sheet) {
        return buildZip(workbookFiles(sheet || {}));
    }

    function download(filename, sheet) {
        var bytes = build(sheet);
        if (typeof Blob !== "function" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
            return false;
        }
        var blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        var url = URL.createObjectURL(blob);
        var link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 500);
        return true;
    }

    window.VXXLSX = {
        build: build,
        download: download
    };
})();
