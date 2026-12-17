import { createTheme, alpha } from '@mui/material/styles'

const PRIMARY = '#7c8cff'
const CYAN = '#22d3ee'

export const appTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: PRIMARY, light: '#a5b0ff', dark: '#5566e6' },
    secondary: { main: CYAN },
    success: { main: '#2ee6a6', dark: '#14b887' },
    error: { main: '#ff5c7a' },
    warning: { main: '#ffb84d' },
    background: { default: '#070913', paper: '#0e1120' },
    text: { primary: 'rgba(255,255,255,0.94)', secondary: 'rgba(255,255,255,0.6)' },
    divider: 'rgba(255,255,255,0.08)',
    action: { hover: 'rgba(255,255,255,0.06)', selected: alpha(PRIMARY, 0.16) },
  },
  typography: {
    fontFamily: '"Cairo", "Inter", "Segoe UI", -apple-system, BlinkMacSystemFont, "Roboto", sans-serif',
    h5: { fontWeight: 800, letterSpacing: '-0.01em' },
    h6: { fontWeight: 700, letterSpacing: '-0.01em' },
    subtitle2: { fontWeight: 700, letterSpacing: '0.04em', fontSize: '0.72rem' },
    button: { fontWeight: 700 },
  },
  shape: { borderRadius: 14 },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          backgroundColor: '#070913',
          backgroundImage: `
            radial-gradient(ellipse 70% 50% at 10% -10%, ${alpha(PRIMARY, 0.22)}, transparent 60%),
            radial-gradient(ellipse 60% 45% at 100% 0%, ${alpha(CYAN, 0.1)}, transparent 55%),
            linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)
          `,
          backgroundSize: 'auto, auto, 44px 44px, 44px 44px',
          backgroundAttachment: 'fixed',
          minHeight: '100vh',
        },
      },
    },
    MuiPaper: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiAppBar: { styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiButton: {
      styleOverrides: {
        root: { textTransform: 'none', borderRadius: 11, boxShadow: 'none', '&:hover': { boxShadow: 'none' } },
        containedPrimary: {
          background: `linear-gradient(135deg, ${PRIMARY}, #5566e6)`,
          boxShadow: `0 6px 20px ${alpha(PRIMARY, 0.35)}`,
        },
        containedSuccess: {
          background: 'linear-gradient(135deg, #2ee6a6, #14b887)',
          color: '#04140d',
          boxShadow: `0 6px 20px ${alpha('#2ee6a6', 0.3)}`,
        },
        containedError: {
          background: 'linear-gradient(135deg, #ff5c7a, #e0334f)',
          boxShadow: `0 6px 20px ${alpha('#ff5c7a', 0.3)}`,
        },
      },
    },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 10 } } },
    MuiTableCell: {
      styleOverrides: {
        head: {
          fontWeight: 700, fontSize: '0.75rem', letterSpacing: '0.04em',
          color: 'rgba(255,255,255,0.55)', backgroundColor: 'rgba(0,0,0,0.25)',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        },
        body: { borderBottom: '1px solid rgba(255,255,255,0.05)' },
      },
    },
    MuiTextField: { defaultProps: { variant: 'outlined', size: 'small' } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 11,
          backgroundColor: 'rgba(0,0,0,0.25)',
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,0.22)' },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: PRIMARY, borderWidth: 1 },
        },
        notchedOutline: { borderColor: 'rgba(255,255,255,0.1)' },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: { fontWeight: 600, borderRadius: 8 },
        sizeSmall: { height: 24, fontSize: '0.72rem' },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          '&.Mui-selected': {
            backgroundColor: alpha(PRIMARY, 0.2),
            borderInlineStart: `3px solid ${PRIMARY}`,
            '&:hover': { backgroundColor: alpha(PRIMARY, 0.28) },
          },
        },
      },
    },
    MuiDialog: { styleOverrides: { paper: { backgroundImage: 'none' } } },
    MuiTooltip: { styleOverrides: { tooltip: { fontSize: '0.75rem', borderRadius: 8 } } },
    MuiTab: { styleOverrides: { root: { textTransform: 'none', fontWeight: 700 } } },
    MuiToggleButton: { styleOverrides: { root: { textTransform: 'none', fontWeight: 700, borderRadius: 10 } } },
  },
})
