var NavFitMerge = (function () {
    'use strict';

    const scoring = typeof module !== 'undefined' && module.exports ? require('./report-scoring') : ReportScoring;
    const maxID = 2147483647; // Access Long Integer
    const maxParentID = 32767; // Folders.Parent is a signed Access Integer

    function validID(value) {
        return (typeof value === 'number' || typeof value === 'string') &&
            /^\d+$/.test(String(value)) && Number(value) > 0 && Number(value) <= maxID;
    }

    function folderKey(parent, folder) {
        const name = String(folder.FolderName ?? '').trim().toUpperCase();
        // An unnamed folder has no match. Keep it and its children as a distinct branch.
        return name ? parent + ':' + name : null;
    }

    function inspect(database, label) {
        if (!Array.isArray(database?.folders) || !Array.isArray(database.reports) || !Array.isArray(database.summary)) {
            throw new Error('The ' + label + ' NAVFIT needs folders, reports, and summary profiles.');
        }
        const folderIDs = new Set();
        const children = new Map();
        let highestFolder = 0;
        for (const folder of database.folders) {
            const id = Number(folder?.FolderID);
            if (!validID(folder?.FolderID) || folderIDs.has(id)) {
                throw new Error('The ' + label + ' NAVFIT has an invalid or duplicate Folder ID.');
            }
            folderIDs.add(id);
            highestFolder = Math.max(highestFolder, id);
            const parent = Number(folder.Parent ?? 0);
            if (folder.Parent != null && !/^\d+$/.test(String(folder.Parent))) {
                throw new Error('Folder ' + id + ' has an invalid parent in the ' + label + ' NAVFIT.');
            }
            if (!children.has(parent)) children.set(parent, []);
            children.get(parent).push(folder);
        }

        // Access can return child rows before their parents. Walk from the top regardless of row order.
        const orderedFolders = (children.get(0) || []).slice();
        for (const folder of orderedFolders) {
            for (const child of children.get(Number(folder.FolderID)) || []) orderedFolders.push(child);
        }
        if (orderedFolders.length !== database.folders.length) {
            throw new Error('The ' + label + ' NAVFIT has a missing parent folder or a folder cycle. Repair the folder hierarchy before merging.');
        }

        const reportIDs = new Set();
        let highestReport = 0;
        for (const report of database.reports) {
            const id = Number(report?.ReportID);
            if (!validID(report?.ReportID) || reportIDs.has(id)) {
                throw new Error('The ' + label + ' NAVFIT has an invalid or duplicate Record ID.');
            }
            if (!folderIDs.has(scoring.reportFolderID(report.Parent))) {
                throw new Error('Record ID ' + id + ' has no matching parent folder in the ' + label + ' NAVFIT.');
            }
            reportIDs.add(id);
            highestReport = Math.max(highestReport, id);
        }
        return {orderedFolders, folderIDs, children, highestFolder, highestReport};
    }

    // Build one draft for the whole selection. The caller publishes it only after all files succeed.
    class MergeBatch {
        constructor(destination) {
            const existing = inspect(destination, 'open');
            // Only append to these lists. Existing rows retain any save responses received during upload.
            this.database = {...destination, folders: destination.folders.slice(), reports: destination.reports.slice()};
            this.folderIDs = existing.folderIDs;
            this.highestFolderID = existing.highestFolder;
            this.highestReportID = existing.highestReport;
            this.nextFolderGap = 1;
            this.namedFolders = new Map();
            for (const folder of destination.folders) this.indexFolder(folder);
        }

        indexFolder(folder) {
            const key = folderKey(Number(folder.Parent ?? 0), folder);
            if (key === null) return;
            // A duplicate name under one parent makes a future match ambiguous.
            this.namedFolders.set(key, this.namedFolders.has(key) ? null : Number(folder.FolderID));
        }

        allocateFolderID(limit) {
            let id;
            if (this.highestFolderID < limit) {
                id = ++this.highestFolderID;
            } else {
                // A long-lived database can have high IDs and unused lower numbers.
                while (this.nextFolderGap <= limit && this.folderIDs.has(this.nextFolderGap)) this.nextFolderGap++;
                if (this.nextFolderGap > limit) throw new Error('No Folder IDs between 1 and ' + limit + ' remain for the merge.');
                id = this.nextFolderGap++;
            }
            this.folderIDs.add(id);
            return id;
        }

        mergeFolders(incoming) {
            const mappedFolders = new Map([[0, 0]]);
            const additions = [];
            for (const folder of incoming.orderedFolders) {
                const parent = mappedFolders.get(Number(folder.Parent ?? 0));
                const key = folderKey(parent, folder);
                let id = this.namedFolders.get(key);
                if (id === null) {
                    throw new Error('More than one folder named "' + folder.FolderName + '" matches under the same parent. Rename the duplicate folders before merging.');
                }
                if (id === undefined) {
                    if (parent > maxParentID) throw new Error('Folder ID ' + parent + ' is too large to store as a parent folder in an .accdb.');
                    additions.push(folder);
                    // Reserve the smaller Access parent IDs before assigning IDs to leaves.
                    if (!incoming.children.has(Number(folder.FolderID))) continue;
                    id = this.allocateFolderID(maxParentID);
                }
                mappedFolders.set(Number(folder.FolderID), id);
            }

            // Index new branches after matching this file so its own like-named siblings stay distinct.
            // The next file can match any branch added by this one.
            for (const folder of additions) {
                const sourceID = Number(folder.FolderID);
                if (!mappedFolders.has(sourceID)) mappedFolders.set(sourceID, this.allocateFolderID(maxID));
                const copy = structuredClone(folder);
                copy.FolderID = mappedFolders.get(sourceID);
                copy.Parent = mappedFolders.get(Number(folder.Parent ?? 0));
                this.database.folders.push(copy);
                this.indexFolder(copy);
            }
            return mappedFolders;
        }

        add(source) {
            const incoming = inspect(source, 'uploaded');
            if (!['legacy', 'v33.2'].includes(this.database.edition) || source.edition !== this.database.edition) {
                throw new Error('Both NAVFITs must use the same supported edition. Open NAVFIT: ' + this.database.edition + '. Uploaded NAVFIT: ' + source.edition + '.');
            }
            if (this.highestReportID + source.reports.length > maxID) {
                throw new Error('The open NAVFIT has too few Record IDs left for the uploaded reports.');
            }
            const mappedFolders = this.mergeFolders(incoming);
            const reports = structuredClone(source.reports).sort((a, b) => Number(a.ReportID) - Number(b.ReportID));
            for (const report of reports) {
                report.ReportID = ++this.highestReportID;
                report.Parent = 'a ' + mappedFolders.get(scoring.reportFolderID(report.Parent));
                this.database.reports.push(report);
            }
        }
    }

    function merge(destination, source) {
        const batch = new MergeBatch(structuredClone(destination));
        batch.add(source);
        return batch.database;
    }

    return {merge, MergeBatch};
}());

if (typeof module !== 'undefined' && module.exports) module.exports = NavFitMerge;
