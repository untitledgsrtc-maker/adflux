// src/pages/v2/TeamV2.jsx
//
// Admin team page. Keeps the existing TeamList + TeamMemberModal
// components — those already handle deactivate/reactivate, role chips,
// and the incentive-profile sub-row. We only rebuild the outer chrome
// (header, stats, filters) in v2 style.

import { useEffect, useState, useMemo } from 'react'
import { UserPlus, Search } from 'lucide-react'
import { useTeam } from '../../hooks/useTeam'
import { useIncentive } from '../../hooks/useIncentive'
import { TeamList } from '../../components/team/TeamList'
import { TeamTable } from '../../components/team/TeamTable'
import { TeamMemberModal } from '../../components/team/TeamMemberModal'
import { useAuthStore } from '../../store/authStore'
import '../../styles/team.css'

const FILTERS = [
  { key: 'all',      label: 'All people' },
  { key: 'active',   label: 'Active people' },
  { key: 'inactive', label: 'Deactivated people' },
  { key: 'sales',    label: 'Sales' },
  { key: 'admin',    label: 'Admin' },
]

// Phase 38 — `embedded` prop suppresses own page-head when mounted
// inside PeopleV2 (which renders the shared "People" head once).
export default function TeamV2({ embedded = false, chips = false }) {
  const { members, loading, fetchMembers, deactivateMember, reactivateMember } = useTeam()
  // Phase 781: People -> Team = TeamTable (design board 1); 'Left the company' keeps the cards
  const [people, setPeople] = useState('active')
  const { settings, fetchSettings } = useIncentive()
  const [filter,  setFilter]   = useState('active')
  const [search,  setSearch]   = useState('')
  const [addOpen, setAddOpen]  = useState(false)
  // Phase 621 - HR hires through the offer card (owner approval, Phase 618); direct Add Member is owner-only
  const canAdd = useAuthStore(s => s.profile?.role) === 'admin'
  const [loadErr, setLoadErr]  = useState('')   // §HR: roster load failed — was a silent "No members found"

  async function load() { setLoadErr(''); const { error } = await fetchMembers(); if (error) setLoadErr('Could not load the team. Please retry.') }
  useEffect(() => { load(); fetchSettings() /* eslint-disable-next-line */ }, [])

  const visible = useMemo(() => members.filter(m => {
    if (!search.trim()) return true
    const q = search.toLowerCase()
    return (
      m.name?.toLowerCase().includes(q) ||
      m.email?.toLowerCase().includes(q)
    )
  }), [members, search])

  const stats = useMemo(() => ({
    total:       members.length,
    active:      members.filter(m => m.is_active).length,
    salesCount:  members.filter(m => m.role === 'sales' && m.is_active).length,
    adminCount:  members.filter(m => m.role === 'admin' && m.is_active).length,
  }), [members])

  return (
    <div className="v2d-team">
      {embedded ? (
        canAdd && <div className="tm-add" style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}>
          <button className="v2d-cta" onClick={() => setAddOpen(true)}>
            <UserPlus size={15} />
            <span>{chips ? 'Add person' : 'Add Member'}</span>
          </button>
        </div>
      ) : (
        <div className="v2d-page-head">
          <div>
            <div className="v2d-page-kicker">Your people</div>
            <h1 className="v2d-page-title">Team</h1>
            <div className="v2d-page-sub">
              Manage your sales team, roles, and incentive profiles.
            </div>
          </div>
          {canAdd && <button className="v2d-cta" onClick={() => setAddOpen(true)}>
            <UserPlus size={15} />
            <span>Add Member</span>
          </button>}
        </div>
      )}

      {embedded ? (<>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
          <div className="v2d-search v2d-search--inline" style={{ flex: '1 1 280px', maxWidth: 420 }}>
            <Search size={14} />
            <input placeholder="Search name, email or city" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search people" />
          </div>
          {chips ? <div className="tt-seg" role="group" aria-label="Show">
            {[['active', 'Working now', members.filter(m => m.is_active && m.role !== 'agency').length], ['inactive', 'Left the company', stats.total - stats.active]].map(([k, l, n]) => (
              <button key={k} type="button" className={people === k ? 'on' : ''} aria-pressed={people === k} onClick={() => setPeople(k)}>{l} <span>{n}</span></button>))}
          </div> : <select value={people} onChange={e => setPeople(e.target.value)} aria-label="Show"
            style={{ minHeight: 44, padding: '0 14px', borderRadius: 10, background: 'var(--surface-2, #334155)', color: 'var(--text, #f1f5f9)', border: '1px solid var(--border-strong, #475569)', fontSize: 14, fontFamily: 'inherit', cursor: 'pointer' }}>
            <option value="active">Working now · {members.filter(m => m.is_active && m.role !== 'agency').length}</option>
            <option value="inactive">Left the company · {stats.total - stats.active}</option>
          </select>}
        </div>
        {loading ? (
          <div className="v2d-loading"><div className="v2d-spinner" />Loading team…</div>
        ) : loadErr ? (
          <div className="v2d-team-body" style={{ textAlign: 'center', padding: 24, color: 'var(--danger, #EF4444)' }}>
            {loadErr} <button type="button" onClick={load} style={{ marginLeft: 6, background: 'none', border: 'none', color: 'var(--blue, #3B82F6)', cursor: 'pointer', textDecoration: 'underline', font: 'inherit' }}>Retry</button>
          </div>
        ) : people === 'active' ? (
          <TeamTable chips={chips} members={members} search={search} onDeactivate={deactivateMember} onChanged={fetchMembers} />
        ) : (
          <div className="v2d-team-body">
            <TeamList members={visible} settings={settings} filter="inactive" onDeactivate={deactivateMember} onReactivate={reactivateMember} />
          </div>
        )}
      </>) : (<>
      <div className="v2d-hr-stats">
        <div className="v2d-panel v2d-stat">
          <div className="v2d-stat-l">Total members</div>
          <div className="v2d-stat-v">{stats.total}</div>
        </div>
        <div className="v2d-panel v2d-stat">
          <div className="v2d-stat-l">Active</div>
          <div className="v2d-stat-v v2d-stat-v--ok">{stats.active}</div>
        </div>
        <div className="v2d-panel v2d-stat">
          <div className="v2d-stat-l">Sales</div>
          <div className="v2d-stat-v v2d-stat-v--accent">{stats.salesCount}</div>
        </div>
        <div className="v2d-panel v2d-stat">
          <div className="v2d-stat-l">Admin</div>
          <div className="v2d-stat-v v2d-stat-v--muted">{stats.adminCount}</div>
        </div>
      </div>

      <div className="v2d-hr-toolbar">
        <select
          value={filter}
          onChange={e => setFilter(e.target.value)}
          aria-label="Show people"
          style={{ minHeight: 44, padding: '0 14px', borderRadius: 999, background: 'var(--surface-2, #334155)', color: 'var(--text, #f1f5f9)', border: '1px solid var(--border-strong, #475569)', fontSize: 15, fontFamily: 'inherit', cursor: 'pointer' }}
        >
          {FILTERS.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
        </select>
        <div className="v2d-search v2d-search--inline">
          <Search size={14} />
          <input
            placeholder="Search name or email…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>

      {loading ? (
        <div className="v2d-loading"><div className="v2d-spinner" />Loading team…</div>
      ) : loadErr ? (
        <div className="v2d-team-body" style={{ textAlign: 'center', padding: 24, color: 'var(--danger, #EF4444)' }}>
          {loadErr} <button type="button" onClick={load} style={{ marginLeft: 6, background: 'none', border: 'none', color: 'var(--blue, #3B82F6)', cursor: 'pointer', textDecoration: 'underline', font: 'inherit' }}>Retry</button>
        </div>
      ) : (
        <div className="v2d-team-body">
          <TeamList
            members={visible}
            settings={settings}
            filter={filter}
            onDeactivate={deactivateMember}
            onReactivate={reactivateMember}
          />
        </div>
      )}

      </>)}

      {addOpen && (
        <TeamMemberModal
          mode="add"
          onClose={() => setAddOpen(false)}
          onSuccess={fetchMembers}
        />
      )}
    </div>
  )
}
