import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const INK = '#26221f', SOFT = '#655e57', LINE = '#ddd8cf', BRAND = '#7a1f2e'
const tip = { contentStyle: { background: '#fffdf9', border: `1px solid ${LINE}`, borderRadius: 4, padding: '4px 10px' }, labelStyle: { color: SOFT }, itemStyle: { color: INK }, cursor: { fill: '#f3eee4' } }

/** One measure, one hue, values written on the bars. */
export function Columns({ data, x, y, name, format = String }: { data: object[]; x: string; y: string; name: string; format?: (v: string) => string }) {
  return <ResponsiveContainer width="100%" height={200}>
    <BarChart data={data} margin={{ top: 18, right: 4, left: 4, bottom: 0 }} accessibilityLayer>
      <CartesianGrid vertical={false} stroke={LINE} /><XAxis dataKey={x} tickFormatter={format} tick={{ fill: SOFT, fontSize: 13 }} tickLine={false} axisLine={{ stroke: LINE }} /><YAxis hide allowDecimals={false} />
      <Tooltip {...tip} labelFormatter={l => format(String(l))} /><Bar dataKey={y} name={name} fill={BRAND} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false}><LabelList dataKey={y} position="top" fill={INK} fontSize={13} formatter={(v: unknown) => (v ? String(v) : '')} /></Bar>
    </BarChart>
  </ResponsiveContainer>
}

export function Rows({ data, label, value, name }: { data: object[]; label: string; value: string; name: string }) {
  return <ResponsiveContainer width="100%" height={Math.max(90, data.length * 34 + 10)}>
    <BarChart data={data} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }} accessibilityLayer>
      <XAxis type="number" hide allowDecimals={false} /><YAxis type="category" dataKey={label} width={124} tick={{ fill: INK, fontSize: 14 }} tickLine={false} axisLine={{ stroke: LINE }} />
      <Tooltip {...tip} /><Bar dataKey={value} name={name} fill={BRAND} radius={[0, 4, 4, 0]} maxBarSize={16} isAnimationActive={false}><LabelList dataKey={value} position="right" fill={INK} fontSize={13} /></Bar>
    </BarChart>
  </ResponsiveContainer>
}
