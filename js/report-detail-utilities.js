const promotionCounts = {
    SummarySP: 'Significant Problems', SummaryProg: 'Progressing', SummaryProm: 'Promotable',
    SummaryMP: 'Must Promote', SummaryEP: 'Early Promote'
};

function reportField(block, spec, value) {
    let input;
    if (spec.type === 'select') {
        input = $('<select>').append($('<option>').val('').text(''));
        const options = spec.options.slice();
        if (value != null && value !== '' && !options.includes(value)) options.push(value);
        options.forEach(option => input.append($('<option>').val(option).text(option)));
    } else if (spec.type === 'textarea') {
        input = $('<textarea>').attr('rows', spec.lines || 3);
    } else {
        input = $('<input>').attr('type', spec.type || 'text');
    }
    for (const key of ['min','max','step','maxlength']) {
        if (spec[key] != null) input.attr(key,spec[key]);
    }
    if (spec.readOnly) input.prop('readOnly',true);
    if (/DN[123]$/.test(spec.key)) input.attr('maxlength',255);
    input.attr({name:'block'+block.number,'data-field':spec.key,'aria-label':spec.label})
        .addClass('report-input-element')
        .val(spec.type === 'date' ? formDate(value) : value ?? '');
    const label = $('<label>').addClass('report-field').text(spec.label).append(input);
    if (spec.lines) {
        input.attr('data-lines',spec.lines);
        label.append($('<small>').addClass('line-status'));
        showLineCount(input);
    }
    return label;
}

function showLineCount(input) {
    const limit = Number(input.attr('data-lines'));
    if (!limit) return;
    const count = input.val() ? input.val().split(/\r\n|\n|\r/).length : 0;
    input.attr('aria-invalid',count > limit ? 'true' : 'false');
    input.siblings('.line-status').text(count+' of '+limit+' explicit lines. Printed text may wrap.')
        .toggleClass('text-danger',count > limit);
}

function gradeOptions(block, report) {
    const choices = $('<div>').addClass('report-choices');
    block.labels.forEach((label, index) => {
        const field = block.keys.length === 1 ? block.keys[0] : block.keys[index];
        const input = $('<input type="radio">').attr({name:'block'+block.number,'data-field':field})
            .val(index).addClass('report-input-element')
            .prop('checked', block.keys.length === 1
                ? report[field] != null && Number(report[field]) === index : !!report[field]);
        choices.append($('<label>').append(input,document.createTextNode(' '+label)));
    });
    return choices;
}

function renderReportBlock(block, report) {
    const el = $('<section>').attr('id','block'+block.number).addClass('field-block col-sm-'+block.colWidth);
    const description = block.description === 'larr' ? '' : block.description;
    el.append($('<strong>').text(block.number+'. '+(description || '')));
    if (block.type === 'metric') {
        return el.append($('<div>').attr('data-score',block.metric));
    }
    if (block.type === 'trait') {
        const chaplain = block.number === 39 && reportKind(report.ReportType) === 'FitRep' && roleIsChaplain(report);
        const note = $('<p>').addClass('trait-description');
        if (chaplain) {
            note.text('Chaplain Corps — base block 39 solely on effectiveness in professional religious ministry under CHC standards.');
        } else {
            note.text(block.trait.description);
        }
        el.append(note,gradeOptions(block,report));
        if (!chaplain) {
            el.append($('<p>').addClass('grade-standard').text(block.trait.standards[report[block.trait.key]] || ''));
            const details = $('<details>').append($('<summary>').text('Grade standards'));
            for (const [grade, standard] of Object.entries(block.trait.standards)) {
                details.append($('<p>').append($('<strong>').text(block.labels[grade]+' '),document.createTextNode(standard)));
            }
            el.append(details);
        }
        if (block.bullets) {
            for (let i=1; i<=3; i++) {
                const key = block.keys[0]+'DN'+i;
                el.append(reportField(block,{key,label:'Performance comment '+i,type:'textarea',lines:2},report[key]));
            }
        }
    } else if (block.type === 'parts') {
        for (const part of block.parts) el.append(reportField(block,part,report[part.key]));
    } else if (block.type === 'radio') {
        el.append(gradeOptions(block,report));
    } else if (block.type === 'checkbox') {
        const key = block.keys[0];
        el.append($('<label>').append($('<input type="checkbox">').addClass('report-input-element')
            .attr({name:'block'+block.number,'data-field':key}).prop('checked',!!report[key]),
            document.createTextNode(' '+(block.labels?.[0] || description || key))));
    } else if (['selection','textbox','textarea'].includes(block.type)) {
        block.keys.forEach((key,i) => {
            const type = {selection:'select',textbox:'text',textarea:'textarea'}[block.type];
            const label = block.type === 'selection' ? description : block.labels?.[i] || description || key;
            el.append(reportField(block,{key,label,type,options:block.labels},report[key]));
        });
    }
    if (block.afterMetric) el.append($('<span>').attr('data-score',block.afterMetric));
    return el;
}

function combineReportFields(report, key) {
    const compact = values => values.filter(Boolean).join(' ');
    const name = (last, initials) => [last, compact(initials)].filter(Boolean).join(', ');
    if (['LastName','FirstName','MI','Suffix'].includes(key)) {
        return ['FullName',name(report.LastName,[report.FirstName,report.MI,report.Suffix])];
    }
    if (['RSLastName','RSFI','RSMI'].includes(key)) {
        return ['ReportingSenior',name(report.RSLastName,[report.RSFI,report.RSMI])];
    }
    if (['CounselerLN','CounselerFI','CounselerMI'].includes(key)) {
        return ['Counseler',name(report.CounselerLN,[report.CounselerFI,report.CounselerMI])];
    }
    if (['RSAddress1','RSAddress2','RSCity','RSState','RSZipCd','RSPhone','RSDSN'].includes(key)) {
        const city = [report.RSCity,compact([report.RSState,report.RSZipCd])].filter(Boolean).join(', ');
        return ['RSAddress',[report.RSAddress1,report.RSAddress2,city,report.RSPhone,report.RSDSN].filter(Boolean).join('\r\n')];
    }
    if (['RRSLastName','RRSFI','RRSMI','RRSGrade','RRSCommand','RRSUIC'].includes(key)) {
        return ['RSInfo',compact([name(report.RRSLastName,[report.RRSFI,report.RRSMI]),report.RRSGrade,report.RRSCommand,report.RRSUIC])];
    }
    return null;
}

function updateReportInput(input, report, layout) {
    const key = input.attr('data-field');
    const block = layout.blocks[input.attr('name').slice(5)];
    if (input.is(':radio')) {
        if (block.keys.length === 1) report[key] = Number(input.val());
        else block.keys.forEach(field => { report[field] = field === key; });
    } else if (input.is(':checkbox')) {
        report[key] = input.is(':checked');
    } else if (input.is('[type=number]')) {
        if (!input[0].validity.valid) {
            input.attr('aria-invalid','true');
            input[0].reportValidity();
            return false;
        }
        input.removeAttr('aria-invalid');
        report[key] = input.val() === '' ? null : (Object.hasOwn(promotionCounts,key) ? input.val() : Number(input.val()));
    } else {
        report[key] = input.val() || null;
    }
    if (block.trait) input.closest('.field-block').find('.grade-standard').text(block.trait.standards[report[block.trait.key]] || '');
    showLineCount(input);
    const combined = combineReportFields(report,key);
    if (combined) {
        const [field,value] = combined;
        report[field] = value || null;
        input.closest('.report-page').find('[data-field="'+field+'"]').val(value);
    }
    return true;
}
