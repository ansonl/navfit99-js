/* Narrative fields on the NAVFIT98A v33 Patch 2 forms. Block line limits
 * come from the editor; widths (hundredths of an inch) and Courier sizes
 * come from its printer. Courier advances 0.6 em per printed character. */
var ReportTextLayout = (function () {
    'use strict';
    const chiefTraits = ['LEAD','TAC','PROF','MIS','EO','TEAM','MIL'];

    function supports(report, edition='v33.2') {
        const kind=String(report?.ReportType || '').trim().toLowerCase();
        if (edition!=='v33.2' || !['eval','fitrep','chief'].includes(kind)) return false;
        // NAVPERS 1610/2 covers W2–O6; the flag officer report has separate blocks.
        return kind!=='fitrep' || !/^(?:O[ -]?(?:[789]|10)|RDML|RADM|VADM|ADM|FADM|WO1|W[ -]?1)$/i.test(String(report.Rate || '').trim());
    }

    function fieldLayout(kind, field, commentsPitch) {
        if (field === 'Achievements') return {block:28,label:'Command achievements',maxLines:3,width:755,size:9.65};
        if (field === 'Duties') return {block:29,label:'Duties',maxLines:4,width:755,size:9.65,indent:21};
        if (field === 'Qualifications' && kind === 'eval')
            return {block:44,label:'Qualifications and achievements',maxLines:2,width:715,size:12};
        if (field === 'Comments') {
            if (kind === 'chief')
                return {block:40,label:'Reporting senior comments on performance',maxLines:6,width:760,size:10};
            const large = String(commentsPitch || '').startsWith('12');
            return {block:kind==='eval' ? 43 : 41,label:'Comments on performance',maxLines:18,width:715,
                top:kind==='eval' ? (large ? 468 : 458) : 478,size:large ? 10 : 9,
                pitch:large ? '12 POINT' : '10 POINT',leading:large && kind==='eval' ? 1 : 1.12};
        }
        const bullet = kind === 'chief' && /^([A-Z]+)DN([123])$/.exec(field);
        if (bullet && chiefTraits.includes(bullet[1]))
            return {block:33+chiefTraits.indexOf(bullet[1]),label:'Trait comment '+bullet[2],maxLines:2,width:450,size:9.65};
        return null;
    }

    // Count print cells for narratives or measured glyph widths for other PDF
    // fields. Keep whitespace and prefer a word boundary before splitting a word.
    function wrap(text, width, firstWidth=width, advance=()=>1) {
        const lines = [];
        if (!text) return lines;
        for (const paragraph of text.split('\n')) {
            const chars = Array.from(paragraph);
            if (!chars.length) { lines.push(''); continue; }
            let start = 0;
            while (start < chars.length) {
                const capacity = lines.length ? width : firstWidth;
                let end=start, used=0;
                while (end < chars.length) {
                    const next=used+advance(chars[end]);
                    if (next > capacity+.001) break;
                    used=next;
                    end++;
                }
                if (end===start) throw new RangeError('A single character is wider than the printed field.');
                if (end < chars.length && chars[end]!==' ' && ![' ','-'].includes(chars[end-1])) {
                    // A leading indent has no preceding word to wrap with it.
                    let seenWord = false, lastBreak = start;
                    for (let i=start; i<end; i++) {
                        if (chars[i] !== ' ') seenWord = true;
                        if (seenWord && (chars[i]===' ' || chars[i]==='-')) lastBreak = i+1;
                    }
                    if (lastBreak > start) end = lastBreak;
                }
                lines.push(chars.slice(start,end).join(''));
                start = end;
            }
        }
        return lines;
    }

    function measure(report, field, value, edition='v33.2') {
        if (!supports(report,edition)) return null;
        const layout = fieldLayout(String(report.ReportType).trim().toLowerCase(),field,report.CommentsPitch);
        if (!layout) return null;
        const columns = Math.floor(layout.width * .72 / (layout.size * .6));
        const firstColumns = columns - (layout.indent || 0);
        const text = String(value ?? '').normalize('NFC').replace(/\r\n?/g,'\n').replace(/\t/g,'    ');
        const lines = wrap(text,columns,firstColumns);
        let error = '';
        if (lines.length > layout.maxLines) {
            const capacity = firstColumns===columns ? columns+' characters per line' :
                firstColumns+' characters on line 1 and '+columns+' on later lines';
            error = 'Block '+layout.block+' ('+layout.label+') exceeds its '+layout.maxLines+'-line limit. '+
                'The text uses '+lines.length+' printed lines at '+capacity+(layout.pitch ? ' ('+layout.pitch+')' : '')+'.';
        }
        return {...layout,pitch:layout.pitch || '',columns,firstColumns,lines,usedLines:lines.length,error};
    }
    return {measure,supports,wrap};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ReportTextLayout;
