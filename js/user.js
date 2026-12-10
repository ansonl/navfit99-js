function processNavfitList(navfitList, identity) {
	var filelistHeader = jQuery('<h2/>', {
		text: 'NAVFITs for ' + identity.commonName
	});

	if (navfitList.length == 0) {
		filelistHeader = jQuery('<h2/>', {
			text: 'No private NAVFITs for this CAC affiliation.'
		});
	}


$('#filelist').empty();
		$('#filelist').append(filelistHeader);

	for (var i = 0; i < navfitList.length; i++) {
		var fileIcon = jQuery('<span/>', {
			class: 'glyphicon glyphicon-file',
			html: '&nbsp;'
		});
		var barcodeIcon = jQuery('<span/>', {
			class: 'glyphicon glyphicon-barcode',
			html: '&nbsp;'
		});
		var filenameSpan = jQuery('<span/>', {
			class: 'filename'
		});
		filenameSpan.text(navfitList[i])

		var filenameElement = jQuery('<button/>', {
			class: 'btn btn-primary filelist-btn'
		});

  	(function(navfitUUID, element){
      element.click(function(e) {
        document.location.replace('/file.html?' + fileUUIDKey + '=' + encodeURIComponent(navfitUUID));
  		});
    })(navfitList[i], filenameElement);

		filenameElement.append(fileIcon, barcodeIcon, filenameSpan);
		$('#filelist').append(filenameElement);
	}
}

function showLoginLink() {
	$('#filelist').empty().append($('<a>').addClass('btn btn-primary')
		.attr('href', authBaseURL + authVerifyHandler).text('Log in with CAC'));
	$('#logout-btn').hide();
}

function loadEditorNavfitsFromServer(identity) {
	$('#filelist-loader-aspect').show();

  backendRequest(backendEditorHandler, {
    type: 'POST',
    cache: false,
    success: function(data, textStatus, jqXHR)
    {
    	console.log(data);
    	if (data['Status'] == 0) {
        processNavfitList(data['NavFitDatabase'], identity);
    	} else {
    		showErrorAlertWithText(data['StatusData']);
    	}
    },
    error: function(jqXHR, textStatus, errorThrown)
    {
      if (jqXHR.status === 401) showSessionError();
      else showErrorAlertWithText('Could not load your NAVFIT list.');
    },
    complete(jqXHR, textStatus) {

    	$('#filelist-loader-aspect').hide();
    }
	});
}

$(document).ready(function() { loadSession(setupUserPage); });

function setupUserPage(identity) {
	if (!identity) {
		showLoginLink();
		return;
	}
	setupLogoutButton(identity, function() { document.location.replace('/'); });
	loadEditorNavfitsFromServer(identity);
	enableMainUI();

	$('#edit-form').prop('action', frontendFileHandler);
  //$('#edit-submit-btn').on('click', editSubmitButtonClicked);

	$('#upload-btn').click(uploadFile);
	$('#import-btn').click(importButtonClicked);

  $('#file-input').change( function() {
    uploadFile();
  });

  $('#new-file-btn').click(newFileButtonClicked);
  $('#edit-btn').click(editButtonClicked);

  $('#edit-close-btn').click(editCloseButtonClicked);
	
}
