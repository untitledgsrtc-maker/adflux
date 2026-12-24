// ONE rule for staff photos beside a name: put <Face> in front of the name on any page.
// Drawn for every login (owner's yes, 25 Dec 2026).
// NewUi is only the owner's new LOOK switch (TeamWorkV2, Campaigns), not the photo rule.
import { createContext } from 'react'
import UserAvatar from '../common/UserAvatar'

export const pretty = (n) => (n && n === n.toUpperCase() ? n.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : n || '')
export const NewUi = createContext(null)
export const Face = ({ id, name, size = 24 }) => id ? <UserAvatar className="face" name={name} userId={id} size={size} style={size < 32 ? { fontSize: 12 } : undefined} /> : null
// photo + first name chips, for a list of people
export const People = ({ ids, nameOf }) => <span className="wk-ppls">{ids.map(id => <span key={id}><UserAvatar className="face" name={nameOf(id)} userId={id} size={24} />{pretty(nameOf(id)).split(' ')[0]}</span>)}</span>
