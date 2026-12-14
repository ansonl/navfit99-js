# NAVFITOnline-js

##### View and Edit US Navy NAVFIT files without NAVFIT98A.

![NAVFIT hi res](https://github.com/navfit99/navfit99.github.io/blob/master/assets/img/navfit99-256.png?raw=true)

### Use NAVFITOnline at **[https://navfit99.github.io](https://navfit99.github.io)**. 

#### Master repository for issues and pull requests located at [ansonl/navfit99-js](https://github.com/ansonl/navfit99-js).  ***[navfit99/navfit99.github.io](https://navfit99.github.io)* is the public gh-pages release of *ansonl/navfit99-js* for URL path reasons. ** 

##### Part of NAVFITOnline project: [client-cert-auth](https://github.com/ansonl/client-cert-auth), [navfit99-js](https://github.com/ansonl/navfit99-js), and [navfit99-server](https://github.com/ansonl/navfit99-server)

#### The CAC login demo server is hosted on a personal VM and likely be down due to restarts, etc ~~bears~~. *Recommend you run [client-cert-auth](https://github.com/ansonl/client-cert-auth) on your own machine and change `authBaseURL` (explained in Step #3 in instructions below) to run your own CAC login server.*

![NAVFIT online demo clip](https://github.com/ansonl/navfit99-js/raw/master/assets/img/navfit99capture.gif)

### What is NAVFITOnline?
NAVFITOnline is an open source project that allows you to view and edit NAVFIT98A database (.accdb) files. The provided [GitHub pages version of the webapp](https://navfit99.github.io) uses a publicly accessible server on the internet for functionality. This server is intended for demo purposes only. 

Users that may find this helpful include:
- Apple Mac OSX users
- Linux users
- Windows users unable to install MSAccess drivers or NAVFIT98A
- Users who want to view older electronic evaluations when NAVFIT98A is no longer available. 

NAVFITOnline's development name in parts of the codebase is NAVFIT99.

### Features of NAVFITOnline
- Choose **Upload NAVFIT .accdb** under **Start Editing NAVFITs** to open a NAVFIT98A Access file.
- With a NAVFIT open, choose **Merge .accdb** beside **Save** and select one or more files of the same edition. The server decodes and deletes each temporary upload. The browser merges the files in picker order. Folders match by name under the same parent, ignoring capitalization and surrounding spaces, including folders added by an earlier file. New branches keep their hierarchy. Imported reports receive consecutive Record IDs starting after the highest ID in the open file. Matching folders keep their settings, and the open file keeps its summary profiles and editor list. If a file fails, the alert names it and the open draft keeps its previous edits. After a successful merge, review the result and choose **Save**. The usual **Auto Summary On** rules apply when saving.
- Create new NAVFIT database files. Use **Edit existing via UUID** to reopen one with its ID or the access URL from **Access → Access Link**.
- **View Folders' Reports** in NAVFIT database.
- **View and Edit Reports** in NAVFIT database.
  - **Move Reports** to different Folders (not available in NAVFIT98A)
- **View and Edit entire NAVFIT database** in [JSON](https://developer.mozilla.org/en-US/docs/Learn/JavaScript/Objects/JSON) (not available in NAVFIT98A).
- **CAC enabled login** through web browser to keep track of user NAVFITs. 
  - Public [https://navfit99.github.io](https://navfit99.github.io) site currently set to accept DoD CAC only. 

#### Future to-dos for NAVFITOnline (aka: Not features of NAVFITOnline)
- View Folders [template] content data. (Implemented on server side already.)
- Move Folders to different Folders. 

 
### Supported report formats

New files start with the **Root** folder in the NAVFIT98A v33 Patch 2 (2.2.0.332) Access format. Imported databases keep their saved folder names and hierarchy. Select a folder to create an EVAL, FITREP or CHIEFEVAL. Use **Edit Folder** to rename it or change **Auto Summary On**.

The editor calculates trait averages for each member and summary group. The reporting senior enters the CHIEFEVAL summary ranking in block 42. RSCA comes from the reporting senior's history for the paygrade. With **Auto Summary On**, saving a report counts promotion recommendations from reports of the same form in its immediate folder and writes the five totals to every report in that folder. Keep each summary group in its own folder. When you save from an open report, its form supplies that folder's totals. When you save several edited reports from the list, the last edited report in each folder supplies its totals. With the option off, each report keeps its manually entered totals. If **Print Summary** identifies different summary groups in a folder, choose **Organize reports into folders** in the folder’s report list. Review the folders and save your changes.

The comments editor counts printed lines as you type. EVAL and FITREP comments allow 18 lines, with 95 columns at 10 POINT or 85 at 12 POINT. CHIEFEVAL reporting senior comments allow 6 lines of 91 columns. Use **Show printable lines** to check where a paragraph wraps.

**Print Report** previews a two-page PDF for the selected report. **Print Folder** combines the reports directly in the selected folder. **Print Summary** creates its summary letter with continuation sheets when needed. If the database has summary profiles, you can select one for the letter. Each PDF uses a saved version of the file and is generated in your browser. **Download .accdb** exports the entire Access file.

NAVFIT99 generates its own PDF backgrounds from the lines, boxes, and labels in the NAVFIT98A v33 Patch 2 printing code. The browser overlays the saved data on those backgrounds. The supported forms are NAVPERS 1616/26 (E1–E6), 1610/2 (W2–O6), 1616/27 (E7–E9), and summary letter 1610/1. Review the PDF before printing. [Navy release and documentation](https://mn3p.navy.mil/web/performance)

### This seems like a limited solution. Why don't you make a \[cloud/centralized/reorganized/insert word here\] evaluation system?

NAVFITOnline is meant to be a "drop-in" "shim" solution for working with the current NAVFIT98A program and format. Making a new CMS system for Navy evaluations is a different project. The goal of NAVFITOnline is to retain compatibility with the NAVFIT98A program *(ex: make changes in NAVFITOnline -> open in NAVFIT98A)*.  To allow users a different way to view and edit evaluations if NAVFIT98A is unavailable for some reason. 

The main feature of NAVFITOnline is the ability to read and write the NAVFIT98A database files on a non-windows environment. Using this feature, we can manipulate the raw data of any evaluation so pretty much any feature is possible while maintaining compatibility with the current NAVFIT98A.

### Why have you not implemented X feature, yet? 

NAVFITOnline is currently a side project that I work on in my free time. If you would like to contribute or suggest features, please create an issue or pull request. 

#### Security of NAVFITOnline public demo site [https://navfit99.github.io](https://navfit99.github.io)
- NAVFIT data is encrypted using [AES](https://en.wikipedia.org/wiki/Advanced_Encryption_Standard) and a 128 bit secret key kept on the server as an environment variable. 
- **Encrypted NAVFIT data are stored on a publicly accessible Redis database.**
- User authentication tokens are stored as [SHA256](https://csrc.nist.gov/csrc/media/publications/fips/180/4/final/documents/fips180-4-draft-aug2014.pdf) hashes.
-  **Hashed user authentication tokens are stored on a publicly accessible Redis database.**
- The login service returns a token in the URL fragment. The browser removes the fragment immediately, keeps the token in session storage, and sends it in the Authorization header. The frontend obtains the signed-in identity from the backend's `/me` endpoint.
- Private files are associated with the 10-digit DoD ID on your CAC. CACs with the same DoD ID open the same private file list, including after renewal or a change of affiliation. In a private NAVFIT, select **Access → Manage editors** to grant or revoke access by DoD ID. Each editor can change the list and keeps their own access when saving it.
- Certificate revovation checking is turned off. 
-  **The decision to use a publicly accessible database for storage was made to balance the cost of running the public demo server backend (navfit99-server) on Heroku.** As with all protected data, there is always the possibility of an exploit or brute force attack to decrypt data. 
- Public and private NAVFITs expire after 28 days of inactivity. The timer starts when you create or upload a file and resets whenever you open, download, or save it.

### Can I run NAVFITOnline on my own computer?
Yes, please see each project portions' READMEs' *Setup* section.

#### Local preview with a dummy CAC

Run a disposable local Java and Go stack backed by the same test Redis database. Configure Go’s `FRONTEND_URL` as `https://127.0.0.1:48329` and give its server certificate an IP SAN of `127.0.0.1`. Set `NAVFIT_PREVIEW_CA_FILE` to the PEM CA for that server certificate. Set `NAVFIT_PREVIEW_CLIENT_CERT_FILE` and `NAVFIT_PREVIEW_CLIENT_KEY_FILE` to the PEM certificate chain and private key of a dummy CAC trusted by the test Go service. Keep these test credentials outside the frontend checkout.

With Node.js 22.1 or later, run `node tests/preview.cjs`, open `http://127.0.0.1:48329`, and select **Login with CAC**. The preview presents the dummy certificate to Go. To change ports, set `NAVFIT_PREVIEW_ORIGIN`, `NAVFIT_PREVIEW_API_PORT` (Java, default `48331`), and `NAVFIT_PREVIEW_AUTH_PORT` (Go, default `48332`). Keep Go’s HTTPS callback on the same host and port as the HTTP preview. Optionally, `NAVFIT_PREVIEW_EXAMPLES_DIR` serves `report.pdf`, `folder.pdf`, and `summary-letter.pdf` under `/examples/`.

### What is NAVFIT98A?
NAVFIT98A is a Windows program created by SPAWAR that allows people to organize and edit U.S. Navy Evaluations and Fitness Reports. NAVFIT98A is available for Windows. See [here](http://www.public.navy.mil/bupers-npc/career/performanceevaluation/Pages/default.aspx) for more information.

If you are looking for the Microsoft Access Database Engine 2007 Driver and it is unavailable on Microsoft, you may use the backup [here](https://github.com/navfit99/backup) at your own risk. 

### Is NAVFITOnline associated with the U.S. Government?
NO.

### What is your relation to the U.S. Government?
I am an active duty service member in the U.S. Navy. **This project is currently a personal project and has NO relation to the U.S. Government.**

### Is there a warranty for NAVFITOnline? what license is there?
NO. NAVFITOnline is released under MIT License with attribution required.

-----

#### Steps to host your own NAVFITOnline:

1. Install a web browser. *Tested in Chrome, but should be compatible with most browsers.* 
2. Get code with `git clone https://github.com/ansonl/navfit99-js.git` or use *Clone or download* button above.
3.  If desired, change `backendBaseURL` and `authBaseURL` in `js/constants.js` to point to your own instances of [navfit99-server](https://github.com/ansonl/navfit99-server) and [client-cert-auth](https://github.com/ansonl/client-cert-auth). 
  - See other project repos for specific setup directions.
4. Drag to a web accessible directory on your computer. 
5. Start web server and browse to `index.html` location to using NAVFITOnline. 
  - You can create a quick web server by starting command line (Windows+X) or terminal, navigating to the project directory (cd), and running `python -m http.server 8080`. (Requires Python). Visit `localhost:8080` to use the web app.
