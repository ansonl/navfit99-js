// Keep soft wraps out of the saved field. The same lines are used for the print preview and PDF.
function setupPrintableField(input, container, report, key) {
    const measure = value => ReportTextLayout.measure(report,key,value);
    const element = input[0];
    let accepted = element.value;
    let layout = measure(accepted);
    if (!layout) return;

    const statusID = element.id+'-status';
    const counts = $('<span>');
    const warning = $('<span>').attr('aria-live','polite');
    const status = $('<small>').addClass('line-status').attr('id',statusID).append(counts,warning);
    const preview = $('<pre>');
    const details = $('<details>').addClass('print-lines-preview').append($('<summary>').text('Show printable lines'),preview);
    container.append(status,details);
    input.addClass('printable-text').attr({'aria-describedby':statusID,wrap:'soft'}).removeAttr('maxlength');
    let composing = false;
    let selection;

    function render(rejected) {
        let message = layout.usedLines+' of '+layout.maxLines+' printable lines, '+layout.columns+' columns';
        if (layout.pitch) message += ' at '+layout.pitch;
        if (layout.firstColumns < layout.columns) message += ' ('+layout.firstColumns+' on the first line)';
        const lastLine = layout.lines[layout.usedLines-1] || '';
        message += '. '+Array.from(lastLine).length+' columns used on line '+(layout.usedLines || 1)+'.';
        counts.text(message);
        const problem = rejected ? 'Edit exceeds the printable area. '+rejected.error+' The previous text was kept.' : layout.error;
        if (warning.text() !== (problem ? ' '+problem : '')) warning.text(problem ? ' '+problem : '');
        status.toggleClass('text-danger',Boolean(problem));
        input.attr({cols:layout.columns,rows:layout.maxLines,'aria-invalid':layout.error ? 'true' : 'false'});
        element.style.setProperty('--print-columns',layout.columns);
        preview.css('text-indent',(layout.columns-layout.firstColumns)+'ch').text(layout.lines.join('\n'));
    }

    // Allow incremental repairs when the imported value or a change of pitch already exceeds the form.
    function canApply(value, next) {
        return !next.error || (layout.error && (next.usedLines < layout.usedLines ||
            (next.usedLines === layout.usedLines && value.length <= accepted.length)));
    }

    function rememberSelection() {
        selection = [element.selectionStart,element.selectionEnd,element.selectionDirection];
    }

    input.on('beforeinput',function(event) {
        const native = event.originalEvent;
        if (!native || composing || native.isComposing) return;
        rememberSelection();
        let insertion = native.data;
        if (['insertLineBreak','insertParagraph'].includes(native.inputType)) insertion = '\n';
        if (native.inputType === 'insertFromPaste' && insertion == null) insertion = native.dataTransfer?.getData('text/plain');
        if (!native.cancelable || insertion == null || !['insertText','insertFromPaste','insertLineBreak','insertParagraph'].includes(native.inputType)) return;
        const value = element.value.slice(0,selection[0])+insertion.replace(/\r\n?/g,'\n')+element.value.slice(selection[1]);
        const next = measure(value);
        if (!canApply(value,next)) {
            event.preventDefault();
            render(next);
        }
    });
    input.on('compositionstart',function() {
        composing = true;
        rememberSelection();
    });
    input.on('compositionend',function() {
        composing = false;
        if (element.value !== accepted) input.trigger('input');
    });
    // Some mobile keyboards, autofill, undo, and the RSCA helper only supply the completed value.
    input.on('input change',function(event) {
        if (composing || event.originalEvent?.isComposing) {
            event.stopPropagation();
            return;
        }
        const value = element.value;
        if (value === accepted) {
            event.stopPropagation();
            return;
        }
        const next = measure(value);
        if (!canApply(value,next)) {
            const restore = selection || [Math.min(element.selectionStart,accepted.length),Math.min(element.selectionEnd,accepted.length),'none'];
            element.value = accepted;
            element.setSelectionRange(...restore);
            event.stopImmediatePropagation();
            render(next);
        } else {
            accepted = value;
            layout = next;
            render();
        }
        selection = null;
    });
    input.on('printlayoutchange',function() {
        layout = measure(accepted);
        render();
    });
    render();
}
