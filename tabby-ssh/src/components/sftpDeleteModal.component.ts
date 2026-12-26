import { Component } from '@angular/core'
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap'
import { BaseComponent } from 'tabby-core'
import { SFTPFile, SFTPSession } from '../session/sftp'

/** @hidden */
@Component({
    templateUrl: './sftpDeleteModal.component.pug',
})
export class SFTPDeleteModalComponent extends BaseComponent {
    sftp: SFTPSession
    item: SFTPFile
    progressMessage = ''
    errorMessage = ''
    private controller = new AbortController()

    constructor (
        private modalInstance: NgbActiveModal,
    ) {
        super()
    }

    async ngOnInit (): Promise<void> {
        this.destroyed$.subscribe(() => this.cancel())
        try {
            await this.run(this.item)
            if (!this.controller.signal.aborted) {
                this.modalInstance.close()
            }
        } catch (error) {
            if (!this.controller.signal.aborted) {
                this.errorMessage = String(error)
            }
        }
    }

    cancel (): void {
        this.controller.abort()
        this.modalInstance.close()
    }

    private isCancelled (): boolean {
        return this.controller.signal.aborted
    }

    async run (file: SFTPFile): Promise<void> {
        if (this.isCancelled()) { return }
        this.progressMessage = file.fullPath
        const options = { owner: this.sftp.owner, generation: this.sftp.coordinator.generation, signal: this.controller.signal }

        if (file.isDirectory) {
            const children = await this.sftp.readdir(file.fullPath, options)
            for (const child of children) {
                if (this.isCancelled()) { return }
                await this.run(child)
                if (this.isCancelled()) {
                    return
                }
            }
            if (!this.isCancelled()) {
                await this.sftp.rmdir(file.fullPath, options)
            }
        } else {
            await this.sftp.unlink(file.fullPath, options)
        }
    }
}
