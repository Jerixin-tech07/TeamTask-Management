const express = require('express');
const path = require('path');
const router = express.Router();
const { query } = require('../db');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const { chatUpload, categorizeMime } = require('../utils/uploader');
const { sendTaskAssignedEmail, sendActivityEmail } = require('../mailer');

function sharedGroupGuard(req, groupId) {
  if (req.user.role === 'admin') return Promise.resolve(true);
  return query.get(
    'SELECT id FROM task_group_members WHERE group_id = ? AND user_id = ?',
    [groupId, req.user.id]
  ).then(row => !!row);
}

router.get('/', authenticateToken, async (req, res) => {
  try {
    let groups;
    if (req.user.role === 'admin') {
      groups = await query.all(`
        SELECT g.*, u.name AS creator_name,
          (SELECT COUNT(*) FROM task_group_members gm WHERE gm.group_id = g.id) AS member_count
        FROM task_groups g JOIN users u ON u.id = g.created_by
        ORDER BY g.created_at DESC
      `);
    } else {
      groups = await query.all(`
        SELECT g.*, u.name AS creator_name,
          (SELECT COUNT(*) FROM task_group_members gm WHERE gm.group_id = g.id) AS member_count
        FROM task_groups g
        JOIN users u ON u.id = g.created_by
        JOIN task_group_members own ON own.group_id = g.id AND own.user_id = ?
        ORDER BY g.created_at DESC
      `, [req.user.id]);
    }

    for (const group of groups) {
      group.members = await query.all(`
        SELECT u.id, u.name, u.email, u.avatar, u.department, u.status
        FROM task_group_members gm JOIN users u ON u.id = gm.user_id
        WHERE gm.group_id = ?
        ORDER BY u.name ASC
      `, [group.id]);
    }
    res.json({ success: true, groups });
  } catch (err) {
    console.error('Error fetching groups:', err);
    res.status(500).json({ success: false, message: 'Internal server error fetching groups.' });
  }
});

router.post('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { name, description, memberIds } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ success: false, message: 'Group name is required.' });
    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Please select at least one group member.' });
    }

    const result = await query.run(
      'INSERT INTO task_groups (name, description, created_by) VALUES (?, ?, ?)',
      [name.trim(), description ? description.trim() : '', req.user.id]
    );
    const groupId = result.lastID;
    for (const rawId of memberIds) {
      const userId = Number(rawId);
      if (!Number.isInteger(userId)) continue;
      const member = await query.get("SELECT id, name, email FROM users WHERE id = ? AND role = 'user' AND status = 'active'", [userId]);
      if (!member) continue;
      await query.run('INSERT OR IGNORE INTO task_group_members (group_id, user_id) VALUES (?, ?)', [groupId, userId]);
    }

    if (req.app.get('io')) req.app.get('io').emit('groups_updated', { groupId });
    res.status(201).json({ success: true, message: 'Group created successfully.', groupId });
  } catch (err) {
    console.error('Error creating group:', err);
    res.status(500).json({ success: false, message: 'Internal server error creating group.' });
  }
});

router.put('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const groupId = Number(req.params.id);
    const existing = await query.get('SELECT id FROM task_groups WHERE id = ?', [groupId]);
    if (!existing) return res.status(404).json({ success: false, message: 'Group not found.' });
    const { name, description, memberIds } = req.body;
    await query.run(
      'UPDATE task_groups SET name = ?, description = ? WHERE id = ?',
      [name ? name.trim() : existing.name, description ? description.trim() : '', groupId]
    );
    if (Array.isArray(memberIds)) {
      await query.run('DELETE FROM task_group_members WHERE group_id = ?', [groupId]);
      for (const rawId of memberIds) {
        const userId = Number(rawId);
        if (Number.isInteger(userId)) {
          await query.run('INSERT OR IGNORE INTO task_group_members (group_id, user_id) VALUES (?, ?)', [groupId, userId]);
        }
      }
    }
    res.json({ success: true, message: 'Group updated successfully.' });
  } catch (err) {
    console.error('Error updating group:', err);
    res.status(500).json({ success: false, message: 'Internal server error updating group.' });
  }
});

router.post('/:id/tasks', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const groupId = Number(req.params.id);
    const group = await query.get('SELECT id, name FROM task_groups WHERE id = ?', [groupId]);
    if (!group) return res.status(404).json({ success: false, message: 'Group not found.' });
    const { title, description, priority, category, deadline } = req.body;
    if (!title || !title.trim()) return res.status(400).json({ success: false, message: 'Task title is required.' });

    const taskResult = await query.run(`
      INSERT INTO tasks (title, description, priority, category, deadline, created_by, group_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [title.trim(), description ? description.trim() : '', priority || 'medium', category || 'General', deadline || null, req.user.id, groupId]);
    const taskId = taskResult.lastID;
    const members = await query.all(`
      SELECT u.id, u.name, u.email
      FROM task_group_members gm JOIN users u ON u.id = gm.user_id
      WHERE gm.group_id = ?
    `, [groupId]);
    for (const member of members) {
      await query.run("INSERT OR IGNORE INTO task_assignments (task_id, user_id, status) VALUES (?, ?, 'pending')", [taskId, member.id]);
      await query.run(`
        INSERT INTO notifications (user_id, title, message, type, link)
        VALUES (?, 'New Group Task Assigned', ?, 'task_assigned', '/tasks')
      `, [member.id, `You have been assigned to group "${group.name}" task: "${title.trim()}"`]);
      sendTaskAssignedEmail(member.email, member.name, {
        title: title.trim(), description: description || '', priority: priority || 'medium', deadline
      }).catch(e => console.error('Group task email error:', e));
    }
    if (req.app.get('io')) req.app.get('io').emit('task_created', { taskId, title: title.trim(), groupId });
    res.status(201).json({ success: true, message: 'Group task created and assigned.', taskId, groupId });
  } catch (err) {
    console.error('Error creating group task:', err);
    res.status(500).json({ success: false, message: 'Internal server error creating group task.' });
  }
});

router.get('/:id/messages', authenticateToken, async (req, res) => {
  try {
    const groupId = Number(req.params.id);
    if (!(await sharedGroupGuard(req, groupId))) return res.status(403).json({ success: false, message: 'You are not a member of this group.' });
    const messages = await query.all(`
      SELECT gm.*, u.name AS sender_name, u.avatar AS sender_avatar, u.role AS sender_role
      FROM group_messages gm JOIN users u ON u.id = gm.sender_id
      WHERE gm.group_id = ? ORDER BY gm.created_at ASC
    `, [groupId]);
    res.json({ success: true, messages });
  } catch (err) {
    console.error('Error fetching group messages:', err);
    res.status(500).json({ success: false, message: 'Internal server error fetching group messages.' });
  }
});

router.post('/:id/messages', authenticateToken, chatUpload.single('attachment'), async (req, res) => {
  try {
    const groupId = Number(req.params.id);
    if (!(await sharedGroupGuard(req, groupId))) return res.status(403).json({ success: false, message: 'You are not a member of this group.' });
    const content = (req.body.content || '').trim();
    const file = req.file;
    if (!content && !file) return res.status(400).json({ success: false, message: 'Message content or attachment is required.' });

    const attachmentData = file ? [
      file.originalname, file.filename,
      path.join('chat', file.filename).replace(/\\/g, '/'), file.size, file.mimetype
    ] : [null, null, null, null, null];
    const result = await query.run(`
      INSERT INTO group_messages (
        group_id, sender_id, content, attachment_original_name, attachment_stored_name,
        attachment_path, attachment_size, attachment_type
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [groupId, req.user.id, content, ...attachmentData]);
    const message = await query.get(`
      SELECT gm.*, u.name AS sender_name, u.avatar AS sender_avatar, u.role AS sender_role
      FROM group_messages gm JOIN users u ON u.id = gm.sender_id
      WHERE gm.id = ?
    `, [result.lastID]);

    if (req.app.get('io')) {
      req.app.get('io').to(`group_${groupId}`).emit('group_message', message);
    }

    res.status(201).json({ success: true, message });
  } catch (err) {
    console.error('Error sending group message:', err);
    res.status(500).json({ success: false, message: 'Internal server error sending group message.' });
  }
});

module.exports = router;
