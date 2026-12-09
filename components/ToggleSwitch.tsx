import React, { useRef } from 'react';
import gsap from 'gsap';
import { useGsapEffect } from '../utils/gsap';

interface Props {
    checked: boolean;
    onChange: () => void;
    ariaLabel?: string;
    label?: string;
    hint?: string;
}

const ToggleSwitch: React.FC<Props> = ({ checked, onChange, ariaLabel, label, hint }) => {
    const knobRef = useRef<HTMLSpanElement>(null);

    useGsapEffect(() => {
        if (!knobRef.current) return;
        gsap.to(knobRef.current, {
            x: checked ? 20 : 0,
            duration: 0.25,
            ease: 'spring(1, 80, 10, 0)',
        });
    }, [checked]);

    return (
        <div className="settings-toggle-row">
            {label && (
                <div className="flex flex-col min-w-0 pr-2">
                    <span className="settings-toggle-label">{label}</span>
                    {hint && <span className="settings-toggle-sublabel">{hint}</span>}
                </div>
            )}
            <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-label={ariaLabel || label}
                onClick={onChange}
                className="settings-toggle"
            >
                <span className={`settings-toggle__track ${checked ? 'settings-toggle__track--on' : ''}`}>
                    <span ref={knobRef} className="settings-toggle__knob" aria-hidden="true" />
                </span>
            </button>
        </div>
    );
};

export default ToggleSwitch;
