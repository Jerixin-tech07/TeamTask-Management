import React, { useEffect, useState } from 'react';
import { apiFetch as fetch } from '../api.js';
import { useAuth } from '../context/AuthContext';
import { Users, Plus, Send, X, CheckCircle2 } from 'lucide-react';

export default function GroupsView({ onViewProfile }) {
  const { user, token, addToast } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [groups, setGroups] = useState([]);
  const [members, setMembers] = useState([]);
  const [activeGroup, setActiveGroup] = useState(null);
  const [messages, setMessages] = useState([]);
  const [content, setContent] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [memberIds, setMemberIds] = useState([]);

  const loadGroups = async () => {
    const res = await fetch('/api/groups', { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();
    if (data.success) setGroups(data.groups || []);
  };

  const loadMembers = async () => {
    if (!isAdmin) return;
    const res = await fetch('/api/users/team', { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();
    if (data.success) setMembers((data.team || []).filter(m => m.role === 'user'));
  };

  const loadMessages = async (groupId) => {
    if (!groupId) return;
    const res = await fetch(`/api/groups/${groupId}/messages`, { headers: { Authorization: `Bearer ${token}` } });
    const data = await res.json();
    if (data.success) setMessages(data.messages || []);
  };

  useEffect(() => { loadGroups(); loadMembers(); }, [token]);
  useEffect(() => { if (activeGroup) loadMessages(activeGroup.id); }, [activeGroup?.id]);

  const createGroup = async (e) => {
    e.preventDefault();
    if (!name.trim() || memberIds.length === 0) return;
    const res = await fetch('/api/groups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name, description, memberIds })
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.message);
    addToast('Group created successfully', 'success');
    setShowCreate(false);
    setName('');
    setDescription('');
    setMemberIds([]);
    loadGroups();
  };

  const sendMessage = async (e) => {
    e.preventEvent?.();
    e.preventDefault();
    if (!activeGroup || !content.trim()) return;
    const res = await fetch(`/api/groups/${activeGroup.id}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ content })
    });
    const data = await res.json();
    if (!data.success) return addToast(data.message || 'Failed to send message', 'error');
    setContent('');
    loadMessages(activeGroup.id);
  };

  return (
    <div className="glass-panel" style={{ display: 'grid', gridTemplateColumns: '280px 1fr', minHeight: '560px' }}>
      <div style={{ borderRight: '1px solid var(--border-light)', padding: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <h3 style={{ margin: 0, fontSize: '15px' }}>My Groups</h3>
          {isAdmin && <button className="btn btn-primary btn-sm" onClick={() => setShowCreate(true)}><Plus size={14} /> Create</button>}
        </div>
        {groups.map(group => (
          <button key={group.id} onClick={() => setActiveGroup(group)}
            style={{ width: '100%', textAlign: 'left', padding: '12px', marginBottom: '8px', borderRadius: '10px',
              border: activeGroup?.id === group.id ? '1px solid #6366f1' : '1px solid var(--border-light)',
              background: activeGroup?.id === group.id ? 'rgba(99,102,241,.12)' : 'var(--bg-card)', cursor: 'pointer', color: 'var(--text-primary)' }}>
            <strong style={{ display: 'block', fontSize: '13px' }}>{group.name}</strong>
            <span style={{ fontSize: '11px', color: 'var(--text-faint)' }}>{group.member_count} members</span>
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {activeGroup ? (
          <>
            <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-light)' }}>
              <h3 style={{ margin: 0, fontSize: '15px' }}>{activeGroup.name}</h3>
              <div style={{ display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' }}>
                {activeGroup.members?.map(member => (
                  <button key={member.id} onClick={() => onViewProfile?.(member.id)}
                    style={{ display: 'flex', alignItems: 'center', gap: '6px', border: '1px solid var(--border-light)', borderRadius: '999px', background: 'var(--bg-card)', color: 'var(--text-muted)', padding: '5px 9px', cursor: 'pointer' }}>
                    <img src={member.avatar} alt="" style={{ width: '22px', height: '22px', borderRadius: '50%' }} />
                    <span style={{ fontSize: '11px' }}>{member.name}</span>
                  </button>
                ))}
              </div>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '16px', maxHeight: '390px' }}>
              {messages.map(message => (
                <div key={message.id} style={{ marginBottom: '10px', padding: '10px 12px', background: 'var(--bg-card)', borderRadius: '10px' }}>
                  <strong style={{ fontSize: '12px', color: '#a5b4fc' }}>{message.sender_name}</strong>
                  <p style={{ margin: '4px 0 0', fontSize: '13px' }}>{message.content}</p>
                </div>
              ))}
            </div>
            <form onSubmit={sendMessage} style={{ display: 'flex', gap: '8px', padding: '12px', borderTop: '1px solid var(--border-light)' }}>
              <input className="form-input" value={content} onChange={e => setContent(e.target.value)} placeholder="Message this group..." />
              <button className="btn btn-primary" type="submit"><Send size={15} /></button>
            </form>
          </>
        ) : (
          <div style={{ display: 'grid', placeItems: 'center', color: 'var(--text-faint)', height: '100%' }}>
            <div style={{ textAlign: 'center' }}><Users size={28} /><p>Select a group</p></div>
          </div>
        )}
      </div>

      {showCreate && (
        <div className="modal-overlay" onClick={() => setShowCreate(false)}>
          <form className="modal-dialog" onSubmit={createGroup} onClick={e => e.stopPropagation()} style={{ maxWidth: '520px', padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Create Group</h3>
              <button type="button" className="btn btn-secondary btn-icon" onClick={() => setShowCreate(false)}><X size={16} /></button>
            </div>
            <div className="form-group"><label className="form-label">Group Name</label><input className="form-input" value={name} onChange={e => setName(e.target.value)} required /></div>
            <div className="form-group"><label className="form-label">Description</label><textarea className="form-textarea" value={description} onChange={e => setDescription(e.target.value)} /></div>
            <label className="form-label">Members</label>
            <div style={{ maxHeight: '220px', overflowY: 'auto', display: 'grid', gap: '6px' }}>
              {members.map(member => (
                <label key={member.id} style={{ display: 'flex', gap: '8px', padding: '8px', border: '1px solid var(--border-light)', borderRadius: '8px' }}>
                  <input type="checkbox" checked={memberIds.includes(member.id)} onChange={() => setMemberIds(prev => prev.includes(member.id) ? prev.filter(id => id !== member.id) : [...prev, member.id])} />
                  {member.name}
                </label>
              ))}
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '16px' }}><CheckCircle2 size={15} /> Create Group</button>
          </form>
        </div>
      )}
    </div>
  );
}
