import * as React from 'react'
import Checkbox from '@mui/material/Checkbox'
import TextField from '@mui/material/TextField'
import Button from '@mui/material/Button'
import FormControlLabel from '@mui/material/FormControlLabel'
import Select from '@mui/material/Select'
import MenuItem from '@mui/material/MenuItem'
import FormControl from '@mui/material/FormControl'
import InputLabel from '@mui/material/InputLabel'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Paper from '@mui/material/Paper'
import Grid from '@mui/material/Grid'
import PersonAddOutlinedIcon from '@mui/icons-material/PersonAddOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'

import { ErrorType, ActionType } from '../types.js'
import PluginsTable from './pluginsTable'
import AppModal from '../components/AppModal'
import settings from '../settings.json'

let servers = new DOMParser()
    .parseFromString(await (await fetch(`${window.location.protocol === 'https:' ? 'https' : 'http'}://${window.location.hostname}:${settings.port ?? window.location.port}/1.xml`)).text(), 'text/xml')
let instances = []
let _instances = servers.getElementsByTagName('instance')

for (var key in _instances) {
    let obj = _instances[key]
    let server, zone, instanceLocaId, instanceName

    for (var key2 in obj.childNodes) {
        let obj2 = obj.childNodes[key2]
        switch (obj2.nodeName) {
            case 'server':
                server = obj2.childNodes[0].nodeValue
                break
            case 'zone':
                zone = obj2.childNodes[0].nodeValue
                break
            case 'instanceLocaId':
                instanceLocaId = obj2.childNodes[0].nodeValue
                break
            case 'instanceName':
                instanceName = obj2.childNodes[0].nodeValue
                break
            default:
        }
    }
    if (instanceLocaId)
        instances.push({ id: obj.getAttribute('value'), server, zone, instanceLocaId, instanceName })
}

export default function UserSettings({ __, selectedUser, channels, plugins, ws, open, onClose }) {
    selectedUser.name ??= ''
    selectedUser.plugins ??= {}
    const isNewUser = selectedUser.name === ''
    const [name, setName] = React.useState(selectedUser.name)
    const [pass, setPass] = React.useState('')
    const [server, setServer] = React.useState(selectedUser.server ?? instances[0]?.id)
    const [externalEvent, setExternalEvent] = React.useState(selectedUser.externalEvent)

    React.useEffect(() => {
        if (open) {
            setName(selectedUser.name ?? '')
            setPass('')
            setServer(selectedUser.server ?? instances[0]?.id)
            setExternalEvent(selectedUser.externalEvent)
        }
    }, [open, selectedUser])

    const handleSave = () => {
        for (const key in selectedUser.plugins) {
            if (Object.keys(selectedUser.plugins[key]).length === 0)
                delete selectedUser.plugins[key]
        }
        const obj = {
            name,
            pass,
            server,
            plugins: selectedUser.plugins,
            externalEvent,
            state: selectedUser.state,
        }
        if (!isNewUser) {
            obj.id = selectedUser.id
            if (pass === '') obj.pass = selectedUser.pass
        }
        ws.send(JSON.stringify([
            ErrorType.Success,
            isNewUser ? ActionType.AddUser : ActionType.SetUser,
            obj,
        ]))
        onClose()
    }

    return (
        <AppModal
            open={open}
            onClose={onClose}
            maxWidth="lg"
            title={isNewUser ? __('addAccount') : __('accountSettings')}
            subtitle={isNewUser ? __('addAccountHint') : selectedUser.name}
            actions={
                <>
                    <Button onClick={onClose} color="inherit">
                        {__('cancel') ?? 'Cancel'}
                    </Button>
                    <Button variant="contained" onClick={handleSave}>
                        {__('save')}
                    </Button>
                </>
            }
        >
            <Paper
                elevation={0}
                sx={{
                    p: 2.5,
                    mb: 3,
                    borderRadius: 2,
                    border: '1px solid',
                    borderColor: 'divider',
                    bgcolor: 'rgba(0,0,0,0.2)',
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
                    {isNewUser ? (
                        <PersonAddOutlinedIcon color="primary" fontSize="small" />
                    ) : (
                        <EditOutlinedIcon color="primary" fontSize="small" />
                    )}
                    <Typography variant="subtitle2" color="text.secondary">
                        {__('credentials') ?? 'Game credentials'}
                    </Typography>
                </Box>
                <Grid container spacing={2} alignItems="center">
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                        <TextField
                            required
                            fullWidth
                            label={__('username')}
                            value={name}
                            onChange={e => setName(e.target.value)}
                            disabled={!isNewUser}
                        />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                        <TextField
                            required
                            fullWidth
                            type="password"
                            label={__('password')}
                            value={pass}
                            onChange={e => setPass(e.target.value)}
                            placeholder={isNewUser ? '' : '••••••••'}
                        />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 8, md: 4 }}>
                        <FormControl fullWidth required size="small">
                            <InputLabel id="server-select-label">{__('server')}</InputLabel>
                            <Select
                                labelId="server-select-label"
                                label={__('server')}
                                value={server}
                                onChange={e => setServer(e.target.value)}
                            >
                                {instances.map((s, i) => (
                                    <MenuItem value={s.id} key={i}>
                                        {__(s.instanceLocaId) + ' ' + s.instanceName}
                                    </MenuItem>
                                ))}
                            </Select>
                        </FormControl>
                    </Grid>
                    <Grid size={{ xs: 12, sm: 4, md: 2 }}>
                        <FormControlLabel
                            control={
                                <Checkbox
                                    checked={Boolean(externalEvent)}
                                    onChange={e => setExternalEvent(e.target.checked)}
                                />
                            }
                            label={<Typography variant="body2">OR/BTH</Typography>}
                        />
                    </Grid>
                </Grid>
            </Paper>

            {/* الإضافات للحساب الجديد بس؛ الحسابات الموجودة ليها خانة إضافات خاصة في الكارت */}
            {isNewUser ? (
                <>
                    <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1.5 }}>
                        {__('plugins')}
                    </Typography>
                    <PluginsTable plugins={plugins} userPlugins={selectedUser.plugins} channels={channels} __={__} />
                </>
            ) : null}
        </AppModal>
    )
}
