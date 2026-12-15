import React, { useMemo } from 'react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { es } from 'date-fns/locale/es';
import 'react-datepicker/dist/react-datepicker.css';

// Registramos el locale en español
registerLocale('es', es);

interface DateInputProps {
  value: string;
  onChange: (value: string) => void;
  name?: string;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  maxDate?: string | Date;
  minDate?: string | Date;
}

const ACCEPTED_DATE_FORMATS = [
  'dd/MM/yyyy',
  'd/M/yyyy',
  'dd/M/yyyy',
  'd/MM/yyyy',
  'dd-MM-yyyy',
  'd-M-yyyy',
  'yyyy-MM-dd',
];

const MIN_VALID_YEAR = 1900;
const MAX_VALID_YEAR = 2100;

function parseSafeDateValue(input: string | Date | null | undefined): Date | null {
  if (!input) return null;

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    const y = input.getFullYear();
    if (y < MIN_VALID_YEAR || y > MAX_VALID_YEAR) return null;
    return input;
  }

  const trimmed = String(input).trim();
  if (!trimmed) return null;

  // Soporta YYYY-MM-DD y timestamps ISO (YYYY-MM-DDTHH:mm:ss...)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (year < MIN_VALID_YEAR || year > MAX_VALID_YEAR || month < 1 || month > 12 || day < 1 || day > 31) {
      return null;
    }
    const parsed = new Date(year, month - 1, day, 0, 0, 0, 0);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) {
      return null;
    }
    return parsed;
  }

  // Soporta DD/MM/YYYY o DD-MM-YYYY si llegara así al estado
  const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (year < MIN_VALID_YEAR || year > MAX_VALID_YEAR || month < 1 || month > 12 || day < 1 || day > 31) {
      return null;
    }
    const parsed = new Date(year, month - 1, day, 0, 0, 0, 0);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) {
      return null;
    }
    return parsed;
  }

  return null;
}

export default function DateInput({
  value,
  onChange,
  name,
  id,
  required,
  disabled,
  placeholder = 'dd/mm/aaaa',
  className = "mt-1 shadow-sm focus:ring-primary focus:border-primary block w-full sm:text-sm border-gray-300 rounded-md p-2 border",
  maxDate,
  minDate,
}: DateInputProps) {
  const selectedDate = useMemo(() => parseSafeDateValue(value), [value]);
  const parsedMaxDate = useMemo(() => parseSafeDateValue(maxDate) ?? undefined, [maxDate]);
  const parsedMinDate = useMemo(() => parseSafeDateValue(minDate) ?? undefined, [minDate]);

  const openToDate = useMemo(() => {
    if (selectedDate) return undefined;
    if (parsedMaxDate && parsedMaxDate.getTime() < Date.now()) {
      return parsedMaxDate;
    }
    return undefined;
  }, [selectedDate, parsedMaxDate]);

  const handleDateChange = (date: Date | null) => {
    if (!date) {
      onChange('');
      return;
    }
    if (Number.isNaN(date.getTime())) {
      return;
    }
    const year = date.getFullYear();
    // Evitar años parciales (ej. 1, 19, 199 mientras el usuario escribe el año)
    if (year < MIN_VALID_YEAR || year > MAX_VALID_YEAR) {
      return;
    }
    const yearStr = String(year).padStart(4, '0');
    const monthStr = String(date.getMonth() + 1).padStart(2, '0');
    const dayStr = String(date.getDate()).padStart(2, '0');
    onChange(`${yearStr}-${monthStr}-${dayStr}`);
  };

  return (
    <DatePicker
      selected={selectedDate}
      onChange={handleDateChange}
      dateFormat={ACCEPTED_DATE_FORMATS}
      strictParsing
      locale="es"
      name={name}
      id={id}
      required={required}
      disabled={disabled}
      placeholderText={placeholder}
      className={className}
      wrapperClassName="w-full"
      maxDate={parsedMaxDate}
      minDate={parsedMinDate}
      openToDate={openToDate}
      showMonthDropdown
      showYearDropdown
      dropdownMode="select"
      autoComplete="off"
    />
  );
}
