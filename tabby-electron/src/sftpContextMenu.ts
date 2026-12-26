import * as tmp from 'tmp-promise'
import * as fs from 'fs'
import { Subject, Subscription, concatMap, debounceTime } from 'rxjs'
import { Injectable } from '@angular/core'
import { Command, CommandContext, CommandLocation, CommandProvider, NotificationsService, TranslateService } from 'tabby-core'
import { SFTPFile, SFTPSession } from 'tabby-ssh'
import { ElectronPlatformService, resolveInsideBase } from './services/platform.service'
import { createTempDirectoryLease } from './sftpTempDirectory'


/** @hidden */
@Injectable({ providedIn: 'root' })
export class EditSFTPContextMenu extends CommandProvider {
    constructor (
        private translate: TranslateService,
        private platform: ElectronPlatformService,
        private notifications: NotificationsService,
    ) {
        super()
    }

    async provide (context: CommandContext): Promise<Command[]> {
        const { sftpItem: item, sftpPanel: panel } = context
        if (!item || !panel) {
            return []
        }
        const commands: Command[] = [
            {
                id: 'electron:sftp-copy-full-path',
                group: 'electron:sftp-item',
                label: this.translate.instant('Copy full path'),
                locations: [CommandLocation.SFTPItemMenu],
                run: async () => this.platform.setClipboard({
                    text: item.fullPath,
                }),
            },
        ]
        if (!item.isDirectory) {
            commands.push({
                id: 'electron:sftp-edit-locally',
                group: 'electron:sftp-item',
                label: this.translate.instant('Edit locally'),
                locations: [CommandLocation.SFTPItemMenu],
                // Don't hold CommandService's serialized run queue for the whole transfer
                run: async () => { void this.edit(item, panel.sftp).catch(error => console.error('SFTP local edit failed', error)) },
            })
        }
        return commands
    }

    private async edit (item: SFTPFile, sftp: SFTPSession) {
        const directory = await tmp.dir({ unsafeCleanup: true })
        const lease = createTempDirectoryLease(directory.cleanup)
        let tempPath = ''
        let editorOpened = false
        let watcher: fs.FSWatcher|null = null
        let fileWatcher: fs.FSWatcher|null = null
        let closedSubscription: Subscription|null = null
        let stopWatching: () => void = () => undefined
        try {
            tempPath = resolveInsideBase(directory.path, item.name)
            const localPath = tempPath
            const transfer = await this.platform.startDownload(item.name, item.mode, item.size, localPath)
            if (!transfer) {
                await lease.finish()
                return
            }
            await sftp.download(item.fullPath, transfer)
            fs.chmodSync(localPath, 0o700)

            const events = new Subject<string>()
            let watchFile: () => void = () => undefined
            let watchingStopped = false
            stopWatching = () => {
                if (watchingStopped) { return }
                watchingStopped = true
                fileWatcher?.close()
                watcher?.close()
                events.complete()
                closedSubscription?.unsubscribe()
                void lease.finish().catch(error => console.error('SFTP temporary directory cleanup failed', error))
            }
            watcher = fs.watch(directory.path, (_event, filename) => {
                if (!filename || filename.toString() === item.name) {
                    events.next('change')
                    if (_event === 'rename') {
                        watchFile()
                    }
                }
            })
            const onWatchError = (error: Error) => {
                console.error('SFTP local edit watcher failed', error)
                lease.retain()
                this.notifyRecoveryCopy(localPath, true)
                stopWatching()
            }
            watchFile = () => {
                fileWatcher?.close()
                try {
                    fileWatcher = fs.watch(localPath, event => {
                        events.next(event)
                        if (event === 'rename') {
                            setImmediate(watchFile)
                        }
                    })
                    fileWatcher.on('error', onWatchError)
                } catch (error) {
                    if ((error as Error & { code?: string }).code !== 'ENOENT') {
                        onWatchError(error as Error)
                    }
                }
            }
            watchFile()
            events.pipe(debounceTime(1000), concatMap(async () => {
                const release = lease.begin()
                try {
                    const upload = await this.platform.startUpload({ multiple: false }, [localPath])
                    if (!upload.length) {
                        throw new Error('Local file upload did not start')
                    }
                    await sftp.upload(item.fullPath, upload[0])
                    await sftp.chmod(item.fullPath, item.mode)
                } finally {
                    await release()
                }
            })).subscribe({ error: error => {
                console.error('SFTP local edit upload failed', error)
                lease.retain()
                this.notifyRecoveryCopy(localPath, true)
                stopWatching()
            } })
            watcher.on('error', error => {
                onWatchError(error)
            })
            closedSubscription = sftp.closed$.subscribe(() => {
                // shortcut: keep copies after disconnect because shell-opened editors have no reliable exit signal; add lifecycle tracking before cleanup.
                lease.retain()
                this.notifyRecoveryCopy(localPath)
                stopWatching()
            })
            this.platform.openPath(localPath)
            editorOpened = true
        } catch (error) {
            if (editorOpened) {
                lease.retain()
                this.notifyRecoveryCopy(tempPath, true)
            } else {
                stopWatching()
            }
            await lease.finish()
            throw error
        }
    }

    private notifyRecoveryCopy (tempPath: string, syncFailed = false): void {
        const message = syncFailed
            ? 'SFTP changes could not be saved remotely. A local recovery copy is kept at {path}'
            : 'SFTP connection closed. A local edit copy is kept at {path}'
        this.notifications.error(this.translate.instant(message, { path: tempPath }))
    }
}
