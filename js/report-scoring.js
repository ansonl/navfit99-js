// Access report parents can be numeric IDs or text such as "a 1" and "Folder 001".
function reportFolderID(parent) {
    const match = /^(?:(?:a|Folder)\s+)?(\d+)$/i.exec(String(parent).trim());
    return match ? Number(match[1]) : null;
}

// BUPERSINST 1610.10H, enclosure (2), chapter 1, tables 1-2 through 1-4.
var ReportScoring = (function () {
    "use strict";

    const traits = {
        FITREP: ["PROF", "EO", "MIL", "TEAM", "MIS", "LEAD", "TAC"],
        EVAL: ["PROF", "QUAL", "EO", "MIL", "PA", "TEAM", "LEAD"],
        CHIEF: ["LEAD", "TAC", "PROF", "MIS", "EO", "TEAM", "MIL"]
    };
    const countKeys = ["SummarySP", "SummaryProg", "SummaryProm", "SummaryMP", "SummaryEP"];
    const officerGrades = {
        ENS: "O1", LTJG: "O2", LT: "O3", LCDR: "O4", CDR: "O5", CAPT: "O6",
        WO1: "W1", CWO2: "W2", CWO3: "W3", CWO4: "W4", CWO5: "W5"
    };

    function text(value) {
        return String(value == null ? "" : value).trim().toUpperCase();
    }

    function reportTypeLabel(value) {
        const type = text(value);
        return type === "CHIEF" ? "CHIEFEVAL" : type;
    }

    function checked(value) {
        return value === true || value === 1 || value === -1 || ["TRUE", "1", "-1"].includes(text(value));
    }

    function integer(value) {
        if (!/^\d+$/.test(text(value))) return null;
        const parsed = Number(value);
        return Number.isSafeInteger(parsed) ? parsed : null;
    }

    function paygrade(rate) {
        const entry = text(rate).replace(/[\s-]/g, "");
        if (/^(E[1-9]|O[1-6]|W[1-5])$/.test(entry)) return entry;
        if (officerGrades[entry]) return officerGrades[entry];
        if (/^(PO[123]|CPO|SCPO|MCPO|MCPON)$/.test(entry))
            return {PO1: "E6", PO2: "E5", PO3: "E4", CPO: "E7", SCPO: "E8", MCPO: "E9", MCPON: "E9"}[entry];
        // A rating abbreviation ends in the member's rate (e.g. MMN1, LSSCS, CTISN).
        const suffix = entry.match(/^[A-Z]{0,4}(CM|CS|C|[123]|[ACDFHS][RAN])$/);
        if (!suffix) return null;
        if (suffix[1].length === 2 && /^[ACDFHS][RAN]$/.test(suffix[1]))
            return {R: "E1", A: "E2", N: "E3"}[suffix[1][1]];
        return {CM: "E9", CS: "E8", C: "E7", 1: "E6", 2: "E5", 3: "E4"}[suffix[1]] || null;
    }

    function officerCategory(designator, duty) {
        const d = text(designator);
        if (!/^\d{4}$/.test(d)) return "";
        if (/^(11|13|19)/.test(d)) return "URL";
        if (/^12/.test(d) && !/^12[38]/.test(d)) return "12";
        if (/^(14|17)/.test(d)) return d.slice(0, 2);
        if (d[0] === "6" || d[0] === "7") {
            if (duty !== "ACT") {
                if (/^6[1-4]/.test(d)) return "Reserve LDO line";
                if (/^65/.test(d)) return "Reserve LDO staff";
                if (/^7/.test(d)) return "Reserve CWO";
            }
            if (d === "7371") return d;
            if (/^740/.test(d)) return "72";
            if (/^(6[1-48]|7[1-589])/.test(d)) return d.slice(0, 2);
        }
        return d.slice(0, 3);
    }

    function dutyStatus(report) {
        const selected = ["Active", "TAR", "Inactive", "ATADSW"].filter(key => checked(report[key]));
        if (selected.length !== 1) return "";
        return {Active: "ACT", TAR: "TAR", Inactive: "INACT", ATADSW: "AT/ADOS"}[selected[0]];
    }

    function endDate(value) {
        const date = text(value);
        const iso = /^(\d{4})-(\d\d)-(\d\d)(?:[T ].*)?$/.exec(date);
        if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
        const american = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date);
        if (american) return validDate(Number(american[3]), Number(american[1]), Number(american[2]));
        const naval = /^(\d{2})([A-Z]{3})(\d{2})$/.exec(date);
        if (naval) {
            const month = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"].indexOf(naval[2]) + 1;
            const year = Number(naval[1]) + (Number(naval[1]) >= 70 ? 1900 : 2000);
            return validDate(year, month, Number(naval[3]));
        }
        return "";
    }

    function validDate(year, month, day) {
        const date = new Date(Date.UTC(year, month - 1, day));
        if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
        return date.toISOString().slice(0, 10);
    }

    function groupIdentity(report, type, grade, parent, corrections) {
        const supported = Object.hasOwn(traits, type);
        const officer = type === "FITREP";
        const rec = integer(report.PromotionRecom);
        const nob = checked(report.NOB) || rec === 0;
        const observed = !nob && rec >= 1 && rec <= 5;
        const to = endDate(report.ToDate);
        const senior = seniorIdentity(report);

        if (!supported) corrections.push("Use a supported report form (EVAL, FITREP, or CHIEFEVAL).");
        const gradeMatches = officer ? /^[OW]/.test(grade) : type === "CHIEF" ? /^E[789]$/.test(grade) : /^E[1-6]$/.test(grade);
        if (!grade || (supported && observed && !gradeMatches)) {
            const range = {EVAL: "E-1 through E-6", CHIEF: "E-7 through E-9", FITREP: "O-1 through O-6 or W-1 through W-5"};
            const hint = supported && observed ? " (" + range[type] + ")" : "";
            corrections.push("Enter a recognized Grade/Rate in block 2" + hint + ".");
        }
        if (!to) corrections.push("Enter a valid To date (block 15).");
        if (!senior) corrections.push("Enter the reporting senior's name (block 22) or identifier (block 27).");
        if (nob) return corrections.length ? null : JSON.stringify(["NOB", type, grade, to, senior]);
        if (!observed) {
            const block = {EVAL: 45, FITREP: 42, CHIEF: 41}[type];
            corrections.push("Select an individual Promotion Recommendation" + (block ? " (block " + block + ")" : "") + ".");
            return null;
        }
        if (!supported) return null;

        let duty = dutyStatus(report);
        const reportTypes = (officer ? ["Regular", "Concurrent", "OpsCdr"] : ["Regular", "Concurrent"]).filter(key => checked(report[key]));
        const category = officer ? officerCategory(report.Desig, duty) : text(report.UIC);
        const status = text(report.PromotionStatus);
        if (!duty) corrections.push("Select exactly one duty status (block 5).");
        if (!category) corrections.push(officer ? "Enter a four-digit officer designator (block 3)." : "Enter the member UIC (block 6).");
        if (!status) corrections.push("Select Promotion Status (block 8).");
        if (!reportTypes.length) corrections.push(officer
            ? "Select at least one Type of Report (blocks 17–19)."
            : "Select at least one Type of Report (blocks 17–18).");
        if (corrections.length) return null;
        if (!officer && duty === "TAR") duty = "ACT";
        const billet = text(report.BilletSubcat);
        const subcategory = ["N/A", "NA", "NONE"].includes(billet) ? "" : billet;
        // Enlisted UICs are kept separate unless the reporting senior builds a combined group manually.
        // Block 26 distinguishes dual-hatted officer reports.
        return JSON.stringify([parent, type, grade, duty, category, status, to, reportTypes, subcategory,
            senior, officer ? text(report.RSUIC) : ""]);
    }

    function promotionLimits(grade, designator, size) {
        const ep = Math.ceil(size / 5);
        let combinedPercent;
        if (grade === "O1" || grade === "O2") {
            if (!/^6\d{3}$/.test(text(designator))) return {early: 0, combined: 0};
            combinedPercent = 100;
        } else if (/^(E[1-4]|W[12])$/.test(grade)) combinedPercent = 100;
        else if (/^(E[56]|O3)$/.test(grade)) combinedPercent = 60;
        else if (/^(E[789]|W[345]|O4)$/.test(grade)) combinedPercent = 50;
        else if (/^O[56]$/.test(grade)) combinedPercent = 40;
        else return null;
        // The manual specifically permits one EP and one MP for a group of two.
        return {early: ep, combined: size === 2 ? 2 : Math.ceil(size * combinedPercent / 100)};
    }

    function countObject(value) {
        return Object.fromEntries(countKeys.map(key => [key, value]));
    }

    function seniorIdentity(report) {
        return text(report.RSDoDID) || text(report.RSSSN).replace(/-/g, "") || text(report.ReportingSenior);
    }

    function manualCounts(report) {
        const entries = countKeys.map(key => [key, integer(report[key])]);
        return entries.every(entry => entry[1] !== null) ? Object.fromEntries(entries) : null;
    }

    function average(sum, count) {
        return count > 0 ? (Math.round(sum * 100 / count) / 100).toFixed(2) : null;
    }

    function values(collection) {
        return collection instanceof Map ? Array.from(collection.values()) : Object.values(collection || {});
    }

    // NAVFIT98A counts recommendations from the same report form and physical folder.
    function promotionLineKey(report) {
        return reportFolderID(report.Parent) + ":" + text(report.ReportType);
    }

    function autoSummaryEnabled(folder, edition) {
        return edition === "v33.2" && checked(folder?.AutoSummary);
    }

    function folderPromotionTallies(rows) {
        const tallies = new Map();
        for (const row of rows) {
            const rec = integer(row.PromotionRecom);
            if (rec < 1 || rec > 5) continue;
            const key = promotionLineKey(row);
            if (!tallies.has(key)) tallies.set(key, countObject(0));
            tallies.get(key)[countKeys[rec - 1]]++;
        }
        return tallies;
    }

    function promotionFields(report, tallies) {
        if (checked(report.NOB)) {
            return Object.fromEntries(countKeys.map(key => [key, report[key] ?? null]));
        }
        const counts = tallies.get(promotionLineKey(report));
        return Object.fromEntries(countKeys.map(key => [key, String(counts?.[key] ?? 0)]));
    }

    function promotionSummary(report, reports, zeroSummary = false) {
        if (zeroSummary) return countObject("0");
        // Replace the stored copy with the active report's current recommendation.
        const peers = values(reports).filter(row => String(row.ReportID) !== String(report.ReportID));
        peers.push(report);
        return promotionFields(report, folderPromotionTallies(peers));
    }

    function analyze(reports, folders, edition) {
        const results = new Map();
        const groups = new Map();
        const folderMap = new Map(values(folders).map(folder => [Number(folder.FolderID), folder]));
        const rows = values(reports);
        const tallies = edition === "legacy" ? null : folderPromotionTallies(rows);
        for (const report of rows) {
            const type = text(report.ReportType);
            const grade = paygrade(report.Rate);
            const parent = reportFolderID(report.Parent);
            const folder = folderMap.get(parent);
            const auto = autoSummaryEnabled(folder, edition);
            const markedNOB = checked(report.NOB);
            const marks = (traits[type] || []).map(key => integer(report[key])).filter(mark => mark >= 1 && mark <= 5);
            const sum = marks.reduce((total, mark) => total + mark, 0);
            const score = {
                memberAverage: markedNOB ? null : average(sum, marks.length), groupAverage: null,
                groupSize: 0, counts: countObject(0), limits: null, traitSum: 0, traitCount: 0,
                fields: {}, warnings: []
            };
            results.set(String(report.ReportID), score);
            if (!traits[type] || !folder) continue;
            if (auto) score.fields = promotionFields(report, tallies);
            const recommendation = integer(report.PromotionRecom);
            if (markedNOB || recommendation < 1 || recommendation > 5) {
                if (markedNOB && (marks.length || recommendation > 0))
                    score.warnings.push("A wholly Not Observed report must have blank trait grades and an NOB promotion recommendation.");
                if (!markedNOB && recommendation === 0 && marks.length > 3)
                    score.warnings.push("An NOB promotion recommendation permits at most three graded traits.");
                continue;
            }
            if (!marks.length) score.warnings.push("An observed promotion recommendation needs graded traits.");
            if (recommendation >= 3) {
                const twos = marks.filter(mark => mark === 2).length;
                if (marks.includes(1) || twos > 2 || (twos && recommendation > 3))
                    score.warnings.push("The selected promotion recommendation is above the limit for these trait grades.");
                const climate = integer(report.EO);
                if (climate !== null && climate > 0 && climate < 3)
                    score.warnings.push("An observed climate or Chief accountability grade below 3 precludes Promotable or higher.");
                // MIL is the Military Bearing/Character trait on FITREP and EVAL only.
                // On current CHIEFEVAL that same column holds Team Effectiveness (block 39).
                if (edition !== "legacy" && type !== "CHIEF" && integer(report.MIL) === 2)
                    score.warnings.push("A 2.0 in Military Bearing/Character precludes Promotable or higher.");
            }
            const corrections = [];
            const key = groupIdentity(report, type, grade, parent, corrections);
            if (!key) {
                score.groupingWarning = "To calculate the summary group for this report, correct the following fields. " + corrections.join(" ");
                score.warnings.push(score.groupingWarning);
                continue;
            }
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push({score, report, grade, type, recommendation, sum, markCount: marks.length,
                manual: !checked(folder.AutoSummary)});
        }

        for (const members of groups.values()) {
            const counts = countObject(0);
            const ranks = new Map();
            let sum = 0;
            let count = 0;
            for (const member of members) {
                counts[countKeys[member.recommendation - 1]]++;
                sum += member.sum;
                count += member.markCount;
                const rank = integer(member.report.SummaryRank);
                if (rank > 0) ranks.set(rank, (ranks.get(rank) || 0) + 1);
            }
            for (const member of members) {
                const score = member.score;
                const distribution = member.manual ? manualCounts(member.report) : counts;
                if (!distribution) {
                    score.warnings.push("Enter all five manual summary counts, including zero, to establish the group size.");
                    continue;
                }
                const size = countKeys.reduce((total, key) => total + distribution[key], 0);
                const complete = countKeys.every(key => counts[key] === distribution[key]);
                const limits = promotionLimits(member.grade, member.report.Desig, size);
                Object.assign(score, {groupSize: size, counts: distribution, limits});
                if (complete) Object.assign(score, {groupAverage: average(sum, count), traitSum: sum, traitCount: count});
                else score.warnings.push("The manual breakout differs from the reports available in this folder. The group trait average and projected RSCA are unavailable.");
                if (limits && distribution.SummaryEP > limits.early)
                    score.warnings.push("Early Promote recommendations exceed the group limit of " + limits.early + ".");
                if (limits && distribution.SummaryEP + distribution.SummaryMP > limits.combined)
                    score.warnings.push("Combined Must Promote and Early Promote recommendations exceed the group limit of " + limits.combined + ".");
                if (member.type === "CHIEF" && edition !== "legacy") {
                    const rank = integer(member.report.SummaryRank);
                    if (!size) score.warnings.push("An observed Chief report needs a nonzero summary group to assign a rank.");
                    else if (!rank || rank > size) score.warnings.push("Enter an assigned Chief rank from 1 to " + size + ".");
                    else if (ranks.get(rank) > 1) score.warnings.push("Two or more Chiefs have the same assigned rank of " + rank + ".");
                }
            }
        }
        return results;
    }

    function postGroupRSCA(previousSum, previousCount, score) {
        const sum = integer(previousSum);
        const count = integer(previousCount);
        if (sum === null || count === null || sum < count || sum > 5 * count || !score || !score.traitCount) return null;
        return average(sum + score.traitSum, count + score.traitCount);
    }

    // NAVFIT98A computes printed averages and the Chief rank denominator from the physical
    // folder. Keep the original rows intact and return only moves the user can choose to apply.
    function printGroups(reports, folders, edition) {
        const plan = {issues: [], moves: []};
        if (edition !== "v33.2") return plan;
        const folderRows = values(folders);
        const byParent = new Map();
        for (const report of values(reports)) {
            const parent = reportFolderID(report.Parent);
            if (!byParent.has(parent)) byParent.set(parent, []);
            byParent.get(parent).push(report);
        }
        for (const folder of folderRows) {
            const folderID = String(folder.FolderID);
            const rows = byParent.get(Number(folderID)) || [];
            if (!rows.length) continue;
            const groups = new Map();
            const notes = [];
            const draftMessages = [];
            let unmatchedChiefRate = false;
            for (const row of rows) {
                const type = text(row.ReportType);
                const grade = paygrade(row.Rate);
                const nob = checked(row.NOB) || integer(row.PromotionRecom) === 0;
                const corrections = [];
                const key = groupIdentity(row, type, grade, folderID, corrections);
                if (!key) {
                    draftMessages.push("Record ID " + row.ReportID + " — " + corrections.join(" "));
                    continue;
                }
                if (!groups.has(key)) {
                    const subcategory = text(row.BilletSubcat);
                    const label = [reportTypeLabel(type), grade, endDate(row.ToDate), nob ? "NOB" : subcategory].filter(Boolean).join(" ");
                    groups.set(key, {name: label, rows: [], nob});
                }
                groups.get(key).rows.push(row);
                if (type === "CHIEF" && !nob) {
                    const suffix = {E7: "C", E8: "CS", E9: "CM"}[grade];
                    if (!suffix || !text(row.Rate).endsWith(suffix)) unmatchedChiefRate = true;
                }
            }
            const buckets = Array.from(groups.values());
            const mixed = buckets.length > 1 || (draftMessages.length > 0 && buckets.length > 0);
            // Manual counts can represent people in other files, or a senior's choice to combine UICs.
            // The app cannot infer a safe regrouping from such counts.
            const unknownManual = !checked(folder.AutoSummary) && buckets.some(group => {
                if (group.nob) return false;
                const actual = countObject(0);
                for (const row of group.rows) actual[countKeys[integer(row.PromotionRecom) - 1]]++;
                return group.rows.some(row => {
                    const entered = manualCounts(row);
                    return !entered || countKeys.some(key => entered[key] !== actual[key]);
                });
            });
            if (buckets.length > 1) notes.push("Use a separate folder for each summary group. NAVFIT98A uses the reports in the folder to print the summary group average, CHIEFEVAL summary ranking and the summary letter.");
            if (draftMessages.length) {
                const name = folder.FolderName ? 'folder “' + folder.FolderName + '”' : "this folder";
                notes.push("Print Summary for " + name + " needs the following corrections.", ...draftMessages);
            }
            if (unknownManual) notes.push("The manual promotion counts differ from the available reports or are incomplete. Verify which reports belong in the summary group before printing.");
            if (unmatchedChiefRate) notes.push("NAVFIT98A counts Chief rates ending in C, CS or CM when it prints block 42. Verify the summary group size printed in block 42 for this rate.");
            const canMove = mixed && !unknownManual;
            if (notes.length) plan.issues.push({folderID, message: notes.join("\n"), actionAvailable: canMove, blocksSummary: mixed || draftMessages.length > 0 || unknownManual});
            if (!canMove) continue;

            // Keep incomplete drafts together in the source folder. Otherwise leave the largest
            // known group there to minimize moves, preferring observed reports for equal sizes.
            buckets.sort((a, b) => b.rows.length - a.rows.length || Number(a.nob) - Number(b.nob));
            if (!draftMessages.length) buckets.shift();
            const names = new Set(folderRows.filter(f => String(f.Parent) === folderID).map(f => text(f.FolderName)));
            for (const group of buckets) {
                const base = group.name.replace(/[^A-Z0-9 -]/g, " ").replace(/\s+/g, " ").trim().slice(0, 45);
                let name = base;
                let number = 2;
                while (names.has(name)) name = base + " " + number++;
                names.add(name);
                plan.moves.push({sourceFolderID: folderID, name, reportIDs: group.rows.map(row => String(row.ReportID))});
            }
        }
        return plan;
    }

    return {analyze, autoSummaryEnabled, endDate, paygrade, postGroupRSCA, printGroups, promotionSummary, reportFolderID, reportTypeLabel};
}());

if (typeof module !== "undefined" && module.exports) module.exports = ReportScoring;
