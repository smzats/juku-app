import { NextResponse } from 'next/server';
import { fetchAllRows } from '@/lib/examAuth';
import { listCampusOptions } from '@/lib/examPlanCsv';
import { schemaMissing } from '@/lib/lineContacts';
import { requireLineStaff } from '@/lib/lineStaffAuth';

export const runtime = 'nodejs';

type StudentRow = {
  id?: unknown;
  name?: unknown;
  grade?: unknown;
  branch_id?: unknown;
  is_pending_delete?: unknown;
};

type LinkRow = {
  line_contact_id?: unknown;
  student_id?: unknown;
  relation_type?: unknown;
};

type ContactRow = {
  id?: unknown;
  is_blocked?: unknown;
};

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  const students = await fetchAllRows<StudentRow>(auth.admin, 'students', 'id,name,grade,branch_id,is_pending_delete');
  if (students.error) return NextResponse.json({ error: students.error }, { status: 500 });

  const links = await fetchAllRows<LinkRow>(auth.admin, 'line_student_links', 'line_contact_id,student_id,relation_type');
  if (links.error) {
    return NextResponse.json({
      error: schemaMissing(links.error) ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : links.error,
    }, { status: schemaMissing(links.error) ? 503 : 500 });
  }

  const contacts = await fetchAllRows<ContactRow>(auth.admin, 'line_contacts', 'id,is_blocked');
  if (contacts.error) {
    return NextResponse.json({
      error: schemaMissing(contacts.error) ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : contacts.error,
    }, { status: schemaMissing(contacts.error) ? 503 : 500 });
  }

  const campuses = await listCampusOptions(auth.admin);
  if (campuses.error) return NextResponse.json({ error: campuses.error }, { status: 500 });

  const campus = auth.role === 'teacher' ? auth.campus : '';
  const blocked = new Set(contacts.rows.filter((row) => row.is_blocked === true).map((row) => text(row.id)));

  const linksByStudent = new Map<string, LinkRow[]>();
  for (const link of links.rows) {
    const studentId = text(link.student_id);
    const current = linksByStudent.get(studentId) || [];
    current.push(link);
    linksByStudent.set(studentId, current);
  }

  const rows = students.rows.flatMap((student) => {
    const id = text(student.id);
    if (!id || student.is_pending_delete === true) return [];
    const branchId = text(student.branch_id);
    if (campus && branchId !== campus) return [];
    const studentContactIds: string[] = [];
    const guardianContactIds: string[] = [];
    for (const link of linksByStudent.get(id) || []) {
      const contactId = text(link.line_contact_id);
      if (!contactId || blocked.has(contactId)) continue;
      if (text(link.relation_type) === 'guardian') {
        if (!guardianContactIds.includes(contactId)) guardianContactIds.push(contactId);
      } else if (!studentContactIds.includes(contactId)) {
        studentContactIds.push(contactId);
      }
    }
    return [{
      id,
      name: text(student.name) || '名前未設定',
      grade: text(student.grade),
      branch_id: branchId,
      student_linked: studentContactIds.length > 0,
      guardian_linked: guardianContactIds.length > 0,
      student_contact_ids: studentContactIds,
      guardian_contact_ids: guardianContactIds,
    }];
  });

  rows.sort((a, b) => a.id.localeCompare(b.id, 'ja'));
  return NextResponse.json({
    students: rows,
    campuses: campuses.campuses,
    role: auth.role,
    viewer_campus: auth.campus,
  });
}
