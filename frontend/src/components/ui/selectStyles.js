// react-select styles matching the design system's `.input` (soft grey fill, blue focus ring).
export const SELECT_STYLES = {
  control: (base, state) => ({
    ...base,
    minHeight: 32,
    borderRadius: 8,
    border: 0,
    backgroundColor: state.isFocused ? 'var(--bv-surface)' : 'var(--bv-fill)',
    boxShadow: state.isFocused ? '0 0 0 2px var(--bv-acc)' : 'none',
    fontSize: 13,
  }),
  placeholder: (base) => ({ ...base, color: '#94a3b8' }),
  menu: (base) => ({ ...base, borderRadius: 12, overflow: 'hidden', boxShadow: '0 12px 32px -8px rgba(16,24,40,0.18)', zIndex: 40 }),
  option: (base, state) => ({
    ...base,
    fontSize: 13,
    backgroundColor: state.isSelected ? '#1b5bd0' : state.isFocused ? '#edf2fc' : 'white',
    color: state.isSelected ? 'white' : '#0f172a',
  }),
  multiValue: (base) => ({ ...base, borderRadius: 6, backgroundColor: '#edf2fc' }),
  multiValueLabel: (base) => ({ ...base, color: '#174db0', fontWeight: 600, fontSize: 12 }),
  multiValueRemove: (base) => ({ ...base, color: '#174db0', ':hover': { backgroundColor: '#dbe6f9', color: '#17356f' } }),
};
