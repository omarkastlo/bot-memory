import * as React from 'react'
import Box from '@mui/material/Box'
import Paper from '@mui/material/Paper'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Select from '@mui/material/Select'
import MenuItem from '@mui/material/MenuItem'
import FormControl from '@mui/material/FormControl'
import InputLabel from '@mui/material/InputLabel'
import TextField from '@mui/material/TextField'
import FormControlLabel from '@mui/material/FormControlLabel'
import Slider from '@mui/material/Slider'
import Typography from '@mui/material/Typography'
import List from '@mui/material/List'
import ListItemButton from '@mui/material/ListItemButton'
import ListItemText from '@mui/material/ListItemText'
import InputAdornment from '@mui/material/InputAdornment'
import SearchIcon from '@mui/icons-material/Search'
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableContainer from '@mui/material/TableContainer'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider'
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs'
import { TimePicker } from '@mui/x-date-pickers/TimePicker'
import dayjs from 'dayjs'
import { alpha } from '@mui/material/styles'

function PluginOption({ pluginData, channels, userPlugins, plugin, __ }) {
    userPlugins[plugin.key] ??= {}
    const [value, setValue] = React.useState(userPlugins[plugin.key][pluginData.key] ?? pluginData.default)

    const onChange = value => {
        userPlugins[plugin.key][pluginData.key] = value
        setValue(value)
    }
    switch (pluginData.type) {
        case "":
            return <></>
        case "Label":
            return (
                <Typography
                    variant="subtitle2"
                    color="primary.light"
                    sx={{ width: '100%', pb: 1, mb: 1, mt: 1, borderBottom: '1px solid', borderColor: 'divider' }}
                >
                    {__(pluginData.key)}
                </Typography>
            )
        case "Text":
            return (
                <TextField
                    fullWidth
                    label={__(pluginData.key)}
                    value={__(value)}
                    onChange={e => onChange(e.target.value)}
                    sx={{ my: 0.75 }}
                />
            )
        case "Checkbox":
            return (
                <FormControlLabel
                    control={<Checkbox size="small" color="primary" />}
                    label={pluginData.hideText ? "" : __(pluginData.key)}
                    checked={Boolean(value)}
                    onChange={(_, newValue) => onChange(newValue)}
                    sx={{ display: 'block', my: 0.25 }}
                />
            )
        case "Table": {
            const array_chunks = (array, chunk_size) =>
                Array(Math.ceil(array.length / chunk_size))
                    .fill()
                    .map((_, index) => index * chunk_size)
                    .map(begin => array.slice(begin, begin + chunk_size))
            return (
                <TableContainer component={Paper} elevation={0} sx={{ bgcolor: 'rgba(0,0,0,0.25)', mt: 1, borderRadius: 2 }}>
                    <Table size="small" stickyHeader>
                        <TableHead>
                            <TableRow>
                                {pluginData.row.map((cRow, i) => (
                                    <TableCell key={i} sx={{ fontWeight: 600, py: 1 }}>{cRow}</TableCell>
                                ))}
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {array_chunks(pluginData.data, pluginData.row.length).map((e, i) => (
                                <TableRow key={i}>
                                    {e.map((cellData, j) => (
                                        <TableCell key={j} sx={{ py: 1 }}>
                                            <PluginOption
                                                pluginData={cellData}
                                                channels={channels}
                                                userPlugins={userPlugins[plugin.key] ??= {}}
                                                __={__}
                                                plugin={{ key: i }}
                                            />
                                        </TableCell>
                                    ))}
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>
            )
        }
        case "Channel":
            return (
                <FormControl fullWidth size="small" sx={{ my: 0.75 }}>
                    <InputLabel>{__(pluginData.key)}</InputLabel>
                    <Select value={value} label={__(pluginData.key)} onChange={e => onChange(e.target.value)}>
                        {channels?.map((channel, i) => (
                            <MenuItem value={channel.id} key={i}>{channel.name}</MenuItem>
                        ))}
                    </Select>
                </FormControl>
            )
        case "Select":
            return (
                <FormControl fullWidth size="small" sx={{ my: 0.75 }}>
                    <InputLabel>{__(pluginData.key)}</InputLabel>
                    <Select value={value} label={__(pluginData.key)} onChange={e => onChange(e.target.value)}>
                        {pluginData.selection.map((e, i) => (
                            <MenuItem value={i} key={i}>{e}</MenuItem>
                        ))}
                    </Select>
                </FormControl>
            )
        case "Slider":
            return (
                <Box sx={{ my: 1.5 }}>
                    <Typography variant="body2" color="text.secondary" gutterBottom>
                        {__(pluginData.key)}
                    </Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                        <Slider size="small" value={value} onChange={(_, v) => onChange(v)} sx={{ flex: 1 }} />
                        <Typography variant="body2" fontWeight={600} sx={{ minWidth: 40 }}>{`${value}%`}</Typography>
                    </Box>
                </Box>
            )
        case "Time":
            return (
                <LocalizationProvider dateAdapter={AdapterDayjs}>
                    <TimePicker
                        label={__(pluginData.key)}
                        value={dayjs(value) ?? dayjs()}
                        onChange={onChange}
                        slotProps={{ textField: { size: 'small', fullWidth: true, sx: { my: 0.75 } } }}
                    />
                </LocalizationProvider>
            )
        default:
            return null
    }
}

function PluginOptionsPanel({ plugin, channels, userPlugins, __ }) {
    if (!plugin?.pluginOptions?.length) {
        return (
            <Typography variant="body2" color="text.secondary">
                {__("noPluginOptions")}
            </Typography>
        )
    }
    return (
        <Box>
            <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 2 }}>
                {__(plugin.key)}
            </Typography>
            {plugin.pluginOptions.map((pluginData, index) => (
                <PluginOption
                    key={`${plugin.key}-${index}`}
                    pluginData={pluginData}
                    channels={channels}
                    userPlugins={userPlugins}
                    __={__}
                    plugin={plugin}
                />
            ))}
        </Box>
    )
}

function PluginListItem({ plugin, __, userPlugins, selected, onSelect }) {
    userPlugins[plugin.key] ??= {}
    const [state, setState] = React.useState(userPlugins[plugin.key].state)
    const hasOptions = (plugin.pluginOptions?.length ?? 0) > 0

    return (
        <ListItemButton
            selected={selected}
            onClick={() => hasOptions && onSelect(plugin)}
            sx={{
                py: 1.25,
                px: 1.5,
                opacity: hasOptions ? 1 : 0.85,
            }}
        >
            <ListItemText
                primary={__(plugin.key)}
                primaryTypographyProps={{ fontWeight: selected ? 600 : 500, fontSize: '0.9rem' }}
            />
            {!plugin.force ? (
                <Button
                    variant={state ? 'contained' : 'outlined'}
                    color={state ? 'error' : 'success'}
                    size="small"
                    onClick={e => {
                        e.stopPropagation()
                        setState(!state)
                        userPlugins[plugin.key].state = !state
                    }}
                    sx={{ minWidth: 72, ml: 1, flexShrink: 0 }}
                >
                    {__(state ? 'stop' : 'start')}
                </Button>
            ) : (
                <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                    {__("forced") ?? "Required"}
                </Typography>
            )}
        </ListItemButton>
    )
}

export default function PluginsTable({ __, userPlugins, plugins, channels }) {
    const [selectedPlugin, setSelectedPlugin] = React.useState(undefined)
    const [filter, setFilter] = React.useState('')

    const filtered = React.useMemo(() => {
        const q = filter.trim().toLowerCase()
        if (!q) return plugins
        return plugins.filter(p => __(p.key).toLowerCase().includes(q) || p.key.toLowerCase().includes(q))
    }, [plugins, filter, __])

    React.useEffect(() => {
        if (selectedPlugin && !filtered.find(p => p.key === selectedPlugin.key)) {
            setSelectedPlugin(undefined)
        }
    }, [filtered, selectedPlugin])

    return (
        <Paper
            elevation={0}
            sx={{
                display: 'flex',
                flexDirection: { xs: 'column', md: 'row' },
                minHeight: { xs: 400, md: 420 },
                maxHeight: { xs: 'none', md: 'min(58vh, 520px)' },
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 2,
                overflow: 'hidden',
            }}
        >
            <Box
                sx={{
                    width: { xs: '100%', md: '42%' },
                    minWidth: { md: 260 },
                    borderInlineEnd: { md: '1px solid' },
                    borderBottom: { xs: '1px solid', md: 'none' },
                    borderColor: 'divider',
                    display: 'flex',
                    flexDirection: 'column',
                    bgcolor: alpha('#000', 0.2),
                }}
            >
                <Box sx={{ p: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
                    <TextField
                        fullWidth
                        placeholder={__("searchPlugins")}
                        value={filter}
                        onChange={e => setFilter(e.target.value)}
                        slotProps={{
                            input: {
                                startAdornment: (
                                    <InputAdornment position="start">
                                        <SearchIcon fontSize="small" color="action" />
                                    </InputAdornment>
                                ),
                            },
                        }}
                    />
                </Box>
                <List dense disablePadding sx={{ overflow: 'auto', flex: 1, py: 0.5, px: 0.5 }}>
                    {filtered.map((plugin, index) => (
                        <PluginListItem
                            key={index}
                            plugin={plugin}
                            __={__}
                            userPlugins={userPlugins}
                            selected={selectedPlugin?.key === plugin.key}
                            onSelect={setSelectedPlugin}
                        />
                    ))}
                </List>
            </Box>
            <Box sx={{ flex: 1, overflow: 'auto', p: 2.5, bgcolor: 'background.paper' }}>
                {selectedPlugin ? (
                    <PluginOptionsPanel
                        plugin={selectedPlugin}
                        channels={channels}
                        userPlugins={userPlugins}
                        __={__}
                    />
                ) : (
                    <Box
                        sx={{
                            height: '100%',
                            minHeight: 200,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            textAlign: 'center',
                            color: 'text.secondary',
                            gap: 1,
                        }}
                    >
                        <SettingsOutlinedIcon sx={{ fontSize: 48, opacity: 0.35 }} />
                        <Typography variant="body1" fontWeight={500}>
                            {__("selectPluginOptions")}
                        </Typography>
                        <Typography variant="body2" sx={{ maxWidth: 280 }}>
                            {__("selectPluginOptionsHint")}
                        </Typography>
                    </Box>
                )}
            </Box>
        </Paper>
    )
}
