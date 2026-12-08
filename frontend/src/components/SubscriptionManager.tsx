import type { Messages } from '../messages'
import type { Folder, Subscription } from '../types'
import Sheet from './Sheet'

type Props = {
  t: Messages
  folders: Folder[]
  subs: Subscription[]
  onClose: () => void
  onRenameFolder: (folder: Folder) => void
  onDeleteFolder: (folder: Folder) => void
  onMoveSubscription: (subscription: Subscription, folderID: number | null) => void
  onRemoveSubscription: (id: number) => void
}

export default function SubscriptionManager({ t, folders, subs, onClose, onRenameFolder, onDeleteFolder, onMoveSubscription, onRemoveSubscription }: Props) {
  return <Sheet className="manage-panel" onClose={onClose}>
    <span className="eyebrow">ORGANIZE</span>
    <h1>{t.manageTitle}</h1>
    <h2>{t.folders}</h2>
    {folders.map(folder => <div className="manage-row" key={folder.id}>
      <span>{folder.name}</span>
      <button onClick={() => onRenameFolder(folder)}>{t.rename}</button>
      <button onClick={() => onDeleteFolder(folder)}>{t.delete}</button>
    </div>)}
    <h2>{t.feeds}</h2>
    {subs.map(subscription => <div className="manage-row" key={subscription.id}>
      <span>{subscription.feed.title || subscription.feed.url}</span>
      <select value={subscription.folder_id ?? ''} onChange={e => onMoveSubscription(subscription, e.target.value ? Number(e.target.value) : null)}>
        <option value="">{t.uncategorized}</option>
        {folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
      </select>
      <button onClick={() => onRemoveSubscription(subscription.id)}>{t.unsubscribe}</button>
    </div>)}
  </Sheet>
}
