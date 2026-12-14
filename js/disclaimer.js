function setupDisclaimer(forceShow, onAccept = enableMainUI) {
    function accept() {
        $('.disclaimer').hide();
        sessionStorage.setItem(disclaimerKey, true);
        onAccept();
    }

    $('#disclaimer-btn').on('click', accept);
    if (!forceShow && sessionStorage.getItem(disclaimerKey)) {
        accept();
    } else {
        document.getElementById('disclaimer-btn')?.focus({preventScroll:true});
    }
}
