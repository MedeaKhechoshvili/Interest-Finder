"use client";

import { useEffect, useRef, useState } from "react";
import type { ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type PasswordInputProps = Omit<ComponentProps<"input">, "type"> & {
  id: string;
};

// a password field with its own show and hide button inside the right edge
export default function PasswordInput(props: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // the password goes back to hidden when its form is sent
  useEffect(function () {
    const form = inputRef.current?.form;
    if (!form) {
      return;
    }
    function hide() {
      setVisible(false);
    }
    form.addEventListener("submit", hide);
    return function () {
      form.removeEventListener("submit", hide);
    };
  }, []);

  let label = "Show password";
  let icon = <Eye aria-hidden="true" />;
  if (visible) {
    label = "Hide password";
    icon = <EyeOff aria-hidden="true" />;
  }

  return (
    <div className="password-field">
      <Input {...props} ref={inputRef} type={visible ? "text" : "password"} />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="password-toggle"
        aria-label={label}
        aria-controls={props.id}
        title={label}
        disabled={props.disabled}
        onClick={function () {
          setVisible(function (previous) {
            return !previous;
          });
        }}
      >
        {icon}
      </Button>
    </div>
  );
}
