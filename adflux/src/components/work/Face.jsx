// ONE rule for staff photos beside a name: put <Face> in front of the name on any page.
// Drawn for the owner's login on every page; for all staff: drop the isAdminNew check in Face.
// NewUi is only the owner's new LOOK switch (TeamWorkV2, Campaigns), not the photo rule.
import { createContext } from 'react'
import UserAvatar from '../common/UserAvatar'
import { useAuthStore } from '../../store/authStore'
import { isAdminNew } from '../../utils/adminTrial'

export const pretty = (n) => (n && n === n.toUpperCase() ? n.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : n || '')
export const NewUi = createContext(null)
export const Face = ({ id, name, size = 24 }) => useAuthStore(s => isAdminNew(s.profile)) && id ? <UserAvatar className="face" name={name} userId={id} size={size} style={size < 32 ? { fontSize: 12 } : undefined} /> : null
// photo + first name chips, for a list of people
export const People = ({ ids, nameOf }) => <span className="wk-ppls">{ids.map(id => <span key={id}><UserAvatar className="face" name={nameOf(id)} userId={id} size={24} />{pretty(nameOf(id)).split(' ')[0]}</span>)}</span>
