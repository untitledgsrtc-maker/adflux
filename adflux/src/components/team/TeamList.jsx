import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ChevronDown, ChevronUp, MoreVertical,
  Edit2, UserX, UserCheck, Mail, Trash2, UserCircle,
} from 'lucide-react'
import { initials } from '../../utils/formatters'
import UserAvatar from '../common/UserAvatar'
import { MemberStatsCard } from './MemberStatsCard'
import { TeamMemberModal } from './TeamMemberModal'
import { useTeam } from '../../hooks/useTeam'
import { toastError } from '../v2/Toast'

function ConfirmDialog({ title, body, variant = 'danger', onConfirm, onCancel, loading }) {
  return (
    <div className="confirm-overlay">
      <div className="confirm-dialog">
        <div className={`confirm-icon confirm-icon--${variant}`}>
          {variant === 'danger'
            ? <UserX size={22} />
            : <UserCheck size={22} />}
        </div>
        <div className="confirm-title">{title}</div>
        <div className="confirm-body">{body}</div>
        <div className="confirm-actions">
          <button className="btn btn-ghost" onClick={onCancel} disabled={loading}>Cancel</button>
          <button
            className={`btn ${variant === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? 'Processing…' : 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  )
}

function MemberCard({ member, settings, onDeactivate, onReactivate, onEdit }) {
  const navigate = useNavigate()
  const { deleteMember } = useTeam()
  const [expanded, setExpanded]   = useState(false)
  const [menuOpen, setMenuOpen]   = useState(false)
  // Phase 11l — added 'delete' as a third confirm variant for the
  // hard-delete action (only shown on already-inactive members).
  const [confirm, setConfirm]     = useState(null)  // null | 'deactivate' | 'reactivate' | 'delete'
  const [acting, setActing]       = useState(false)
  const [editOpen, setEditOpen]   = useState(false)
  const [deleteErr, setDeleteErr] = useState('')

  const profile = member.staff_incentive_profiles?.[0]
  const isAdmin = member.role === 'admin'

  async function handleConfirm() {
    setActing(true)
    setDeleteErr('')
    if (confirm === 'deactivate' || confirm === 'reactivate') {
      // Phase 667 - the result used to be ignored, so a refused change looked like it worked.
      const res = await (confirm === 'deactivate' ? onDeactivate : onReactivate)(member.id)
      if (res?.error) {
        toastError(res.error, confirm === 'deactivate' ? 'Could not deactivate.' : 'Could not reactivate.')
        setActing(false)
        return
      }
    } else if (confirm === 'delete') {
      const { error } = await deleteMember(member.id)
      if (error) {
        // Don't close the dialog — show the error inline.
        setDeleteErr(error.message || 'Failed to delete user.')
        setActing(false)
        return
      }
    }
    setActing(false)
    setConfirm(null)
  }

  return (
    <>
      <div className={`member-card ${!member.is_active ? 'member-card--inactive' : ''}`}>
        {/* Avatar */}
        <div className={`member-avatar ${isAdmin ? 'member-avatar--admin' : ''}`}>
          <UserAvatar name={member.name} url={member.profile_image_url} style={{ width: '100%', height: '100%' }} />
        </div>

        {/* Info */}
        <div className="member-info">
          <div className="member-name">
            {member.name}
            <span className={`role-badge role-badge--${member.role}`}>{member.designation || ROLE_LABEL[member.role] || member.role}</span>
            {!member.is_active && (
              <span className="badge badge-inactive" style={{ fontSize: 12 }}>Inactive</span>
            )}
          </div>
          <div className="member-email">{member.email}</div>

          <div className="member-meta">
            {profile?.monthly_salary ? (
              <div className="member-meta-item">
                <span className="member-meta-label">Salary</span>
                <span className="member-meta-value">
                  ₹{Number(profile.monthly_salary).toLocaleString('en-IN')}
                </span>
              </div>
            ) : null}
            {profile?.join_date ? (
              <div className="member-meta-item">
                <span className="member-meta-label">Joined</span>
                <span className="member-meta-value">
                  {new Date(profile.join_date).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Actions */}
        <div className="member-actions">
          <button
            className="btn btn-ghost btn-icon"
            title="View stats"
            aria-label={expanded ? 'Hide stats' : 'View stats'}
            aria-expanded={expanded}
            onClick={() => setExpanded(e => !e)}
          >
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          <div style={{ position: 'relative' }}>
            <button
              className="btn btn-ghost btn-icon"
              aria-label={`More actions for ${member.name}`}
              aria-expanded={menuOpen}
              title="More actions"
              onClick={() => setMenuOpen(m => !m)}
            >
              <MoreVertical size={16} />
            </button>

            {menuOpen && (
              <>
                <div
                  style={{ position: 'fixed', inset: 0, zIndex: 9 }}
                  onClick={() => setMenuOpen(false)}
                />
                <div style={{
                  position: 'absolute', right: 0, top: '110%',
                  background: 'var(--surface2)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  minWidth: 160,
                  zIndex: 10,
                  overflow: 'hidden',
                }}>
                  {/* Phase 90 — drill into rep profile page. */}
                  <button
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      width: '100%', padding: '10px 14px',
                      background: 'none', border: 'none',
                      color: 'var(--text)', fontSize: 13, cursor: 'pointer',
                    }}
                    onClick={() => { setMenuOpen(false); navigate(`/people/${member.id}`) }}
                  >
                    <UserCircle size={14} /> View profile
                  </button>
                  <button
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      width: '100%', padding: '10px 14px',
                      background: 'none', border: 'none',
                      color: 'var(--text)', fontSize: 13, cursor: 'pointer',
                    }}
                    onClick={() => { setMenuOpen(false); setEditOpen(true) }}
                  >
                    <Edit2 size={14} /> Edit Details
                  </button>

                  <a
                    href={`mailto:${member.email}`}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '10px 14px',
                      color: 'var(--text)', fontSize: 13, textDecoration: 'none',
                    }}
                    onClick={() => setMenuOpen(false)}
                  >
                    <Mail size={14} /> Send Email
                  </a>

                  {/* Phase 30F — admin map view of this rep's day track. */}
                  <a
                    href={`/admin/gps/${member.id}`}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '10px 14px',
                      color: 'var(--text)', fontSize: 13, textDecoration: 'none',
                    }}
                    onClick={() => setMenuOpen(false)}
                  >
                    📍 Track today
                  </a>

                  <div style={{ borderTop: '1px solid var(--border)' }} />

                  {member.is_active ? (
                    <button
                      style={{
                        display: 'flex', alignItems: 'center', gap: 10,
                        width: '100%', padding: '10px 14px',
                        background: 'none', border: 'none',
                        color: 'var(--danger)', fontSize: 13, cursor: 'pointer',
                      }}
                      onClick={() => { setMenuOpen(false); setConfirm('deactivate') }}
                    >
                      <UserX size={14} /> Deactivate
                    </button>
                  ) : (
                    <>
                      <button
                        style={{
                          display: 'flex', alignItems: 'center', gap: 10,
                          width: '100%', padding: '10px 14px',
                          background: 'none', border: 'none',
                          color: 'var(--success)', fontSize: 13, cursor: 'pointer',
                        }}
                        onClick={() => { setMenuOpen(false); setConfirm('reactivate') }}
                      >
                        <UserCheck size={14} /> Reactivate
                      </button>
                      {/* Phase 11l — hard delete only available on
                          inactive members, and only succeeds if they
                          own zero quotes. Useful for cleaning up test
                          accounts (e.g. brijesh-staging@). */}
                      <button
                        style={{
                          display: 'flex', alignItems: 'center', gap: 10,
                          width: '100%', padding: '10px 14px',
                          background: 'none', border: 'none',
                          color: 'var(--danger)', fontSize: 13, cursor: 'pointer',
                        }}
                        onClick={() => { setMenuOpen(false); setConfirm('delete') }}
                      >
                        <Trash2 size={14} /> Delete permanently
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Expanded stats */}
      {expanded && (
        <MemberStatsCard member={member} settings={settings} />
      )}

      {/* Edit modal */}
      {editOpen && (
        <TeamMemberModal
          mode="edit"
          member={member}
          onClose={() => setEditOpen(false)}
          onSuccess={() => {}}
        />
      )}

      {/* Confirm dialog */}
      {confirm && (
        <ConfirmDialog
          variant={confirm === 'reactivate' ? 'warning' : 'danger'}
          title={
            confirm === 'deactivate' ? 'Deactivate Member?'
            : confirm === 'reactivate' ? 'Reactivate Member?'
            : 'Delete permanently?'
          }
          body={
            confirm === 'deactivate'
              ? `${member.name} will lose access to the app. Their quotes and data are preserved.`
              : confirm === 'reactivate'
              ? `${member.name} will regain full access based on their role.`
              : (
                  <>
                    {`${member.name} will be permanently removed from the team. ` +
                     `This only works if they own ZERO quotes. ` +
                     `The Supabase auth account is NOT deleted — clean that up in Studio → Authentication → Users.`}
                    {deleteErr && (
                      <div style={{
                        marginTop: 12, padding: '8px 12px',
                        background: 'rgba(229,57,53,.1)',
                        border: '1px solid rgba(229,57,53,.3)',
                        borderRadius: 6, color: '#ef9a9a', fontSize: 13,
                      }}>
                        {deleteErr}
                      </div>
                    )}
                  </>
                )
          }
          onConfirm={handleConfirm}
          onCancel={() => { setConfirm(null); setDeleteErr('') }}
          loading={acting}
        />
      )}
    </>
  )
}

// Phase 803.1 - readable role names (were raw codes like OPERATION_EXECUTIVE); same labels as TeamTable
const ROLE_LABEL = { sales: 'Sales', telecaller: 'Telecaller', agency: 'Agency', admin: 'Admin', co_owner: 'Co-owner', hr: 'HR', accounts: 'Accounts', staff: 'Office staff', office_staff: 'Office staff', office_admin: 'Office admin', operation_executive: 'Operations', operation_head: 'Operations head' }

export function TeamList({ members, settings, filter, onDeactivate, onReactivate }) {
  const filtered = members.filter(m => {
    if (filter === 'active')   return m.is_active
    if (filter === 'inactive') return !m.is_active
    if (filter === 'admin')    return m.role === 'admin'
    if (filter === 'sales')    return m.role === 'sales'
    return true
  })

  if (!filtered.length) {
    return (
      <div className="team-empty">
        <div className="team-empty-icon">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
            <circle cx="9" cy="7" r="4"/>
            <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
            <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
          </svg>
        </div>
        <h3>No members found</h3>
        <p>Try a different filter, or add a new team member.</p>
      </div>
    )
  }

  return (
    <div className="team-list">
      {filtered.map(member => (
        <MemberCard
          key={member.id}
          member={member}
          settings={settings}
          onDeactivate={onDeactivate}
          onReactivate={onReactivate}
        />
      ))}
    </div>
  )
}
