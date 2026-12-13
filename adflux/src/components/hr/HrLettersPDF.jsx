// Phase 890 - experience letter + warning letter for the HR person file.
// Same letterhead art, font, company name and signer as the offer letter (OfferLetterPDF.jsx), so every HR
// letter looks like one set. Lazy-loaded by PersonSheet only when HR taps a letter button.
import { Document, Page, Text, View, Image, StyleSheet, Font, pdf } from '@react-pdf/renderer'

Font.register({ family: 'Roboto', fonts: [
  { src: '/fonts/Roboto-Regular.ttf', fontWeight: 400 }, { src: '/fonts/Roboto-Bold.ttf', fontWeight: 700 },
] })
Font.registerHyphenationCallback(w => [w])

const S = StyleSheet.create({
  page: { fontFamily: 'Roboto', fontSize: 11, color: '#0f172a', lineHeight: 1.6, paddingTop: 140, paddingBottom: 100, paddingLeft: 56, paddingRight: 56 },
  bg: { position: 'absolute', top: 0, left: 0, width: 595, height: 842 },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 22, fontSize: 10, color: '#475569' },
  title: { fontSize: 14, fontWeight: 700, textAlign: 'center', marginBottom: 20, textDecoration: 'underline' },
  p: { marginBottom: 12, textAlign: 'justify' },
  sign: { marginTop: 36 },
  b: { fontWeight: 700 },
})

const dmy = (d) => new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

function Letter({ refNo, today, title, children }) {
  return (
    <Document>
      <Page size="A4" style={S.page}>
        <Image src="/letterhead.png" style={S.bg} fixed />
        <View style={S.row}><Text>Ref: {refNo}</Text><Text>Date: {dmy(today)}</Text></View>
        <Text style={S.title}>{title}</Text>
        {children}
        <View style={S.sign}>
          <Text style={S.b}>For Untitled Advertising</Text>
          <Text style={{ marginTop: 34 }}>Brijesh Solanki</Text>
          <Text style={{ color: '#475569', fontSize: 10 }}>Proprietor</Text>
        </View>
      </Page>
    </Document>
  )
}

// p = { name, designation, joined, left_on }; today = YYYY-MM-DD (IST)
export function ExperienceLetter({ p, today }) {
  return (
    <Letter refNo={`UA/HR/EXP/${today.slice(0, 4)}/${p.id.slice(0, 6).toUpperCase()}`} today={today} title="Experience Letter">
      <Text style={S.p}>To whomsoever it may concern,</Text>
      <Text style={S.p}>
        This is to certify that <Text style={S.b}>{p.name}</Text> worked with Untitled Advertising as{' '}
        <Text style={S.b}>{p.designation || 'a team member'}</Text> from <Text style={S.b}>{dmy(p.joined)}</Text> to{' '}
        <Text style={S.b}>{dmy(p.left_on)}</Text>.
      </Text>
      <Text style={S.p}>We thank {p.name} for the work done with us and wish them the best for the future.</Text>
    </Letter>
  )
}

// c = the latest hr_change_requests row the owner approved { new_role, new_salary, from_date }
export function SalaryChangeLetter({ p, today, c }) {
  return (
    <Letter refNo={`UA/HR/SAL/${today.slice(0, 4)}/${p.id.slice(0, 6).toUpperCase()}`} today={today} title="Salary Revision Letter">
      <Text style={S.p}>To,{'\n'}<Text style={S.b}>{p.name}</Text>{'\n'}{p.designation || c.new_role || ''}</Text>
      <Text style={S.p}>
        We are pleased to inform you that your monthly salary is revised to{' '}
        <Text style={S.b}>₹{Math.round(Number(c.new_salary)).toLocaleString('en-IN')}</Text> with effect from{' '}
        <Text style={S.b}>{dmy(c.from_date)}</Text>, in your role as <Text style={S.b}>{p.designation || c.new_role || 'a team member'}</Text>.
      </Text>
      <Text style={S.p}>All other terms of your letter of appointment stay the same.</Text>
    </Letter>
  )
}

// w = { reason, details } typed by HR
export function WarningLetter({ p, today, w }) {
  return (
    <Letter refNo={`UA/HR/WRN/${today.slice(0, 4)}/${p.id.slice(0, 6).toUpperCase()}`} today={today} title="Letter of Warning">
      <Text style={S.p}>To,{'\n'}<Text style={S.b}>{p.name}</Text>{'\n'}{p.designation || ''}</Text>
      <Text style={S.p}>Subject: {w.reason}</Text>
      <Text style={S.p}>{w.details}</Text>
      <Text style={S.p}>
        You are asked to correct this immediately. If it happens again, the company may take further action as per
        your letter of appointment. Please sign a copy of this letter to confirm you have received it.
      </Text>
    </Letter>
  )
}

export async function downloadLetter(doc, fileName) {
  const blob = await pdf(doc).toBlob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = fileName.replace(/[^A-Za-z0-9_.-]/g, '_') + '.pdf'; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
