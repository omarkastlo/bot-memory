import * as React from 'react'
import Button from '@mui/material/Button'
import AppModal from './AppModal'
import PluginsTable from '../modules/pluginsTable'
import { ErrorType, ActionType } from '../types.js'

// خانة الإضافات الخاصة بحساب واحد: بتشتغل على نسخة مؤقتة، ومش بتتحفظ غير بزر Save
export default function AccountPluginsDialog({ open, onClose, row, plugins, channels, ws, __ }) {
    const draft = React.useMemo(
        () => structuredClone(row?.plugins ?? {}),
        [row, open] // eslint-disable-line react-hooks/exhaustive-deps
    )

    if (!row) return null

    const handleSave = () => {
        for (const key in draft) {
            if (Object.keys(draft[key]).length === 0) delete draft[key]
        }
        row.plugins = draft
        ws.send(JSON.stringify([ErrorType.Success, ActionType.SetUser, row]))
        onClose(true)
    }

    return (
        <AppModal
            open={open}
            onClose={() => onClose(false)}
            maxWidth="lg"
            title={`${__('plugins')} — ${row.name}`}
            subtitle={__('pluginsHint')}
            actions={
                <>
                    <Button color="inherit" onClick={() => onClose(false)}>
                        {__('cancel')}
                    </Button>
                    <Button variant="contained" onClick={handleSave}>
                        {__('save')}
                    </Button>
                </>
            }
        >
            <PluginsTable
                plugins={plugins}
                userPlugins={draft}
                channels={channels}
                __={__}
            />
        </AppModal>
    )
}
