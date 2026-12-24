// The owner's new Team page switches this on (TeamWorkV2 `ui`); for everyone else the value is null and Face draws nothing.
import { createContext, useContext } from 'react'
import UserAvatar from '../common/UserAvatar'

export const pretty = (n) => (n && n === n.toUpperCase() ? n.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : n || '')
export const NewUi = createContext(null)
export const Face = ({ id, name, size = 24 }) => useContext(NewUi) && id ? <UserAvatar className="face" name={name} userId={id} size={size} /> : null
// photo + first name chips, for a list of people
export const People = ({ ids, nameOf }) => <span className="wk-ppls">{ids.map(id => <span key={id}><UserAvatar className="face" name={nameOf(id)} userId={id} size={24} />{pretty(nameOf(id)).split(' ')[0]}</span>)}</span>
