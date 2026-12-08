import React, { useState } from 'react';
import { EmptyState } from '../components/EmptyState';
import { apiFetch } from '../lib/api';

export default function Import() {
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [previewData, setPreviewData] = useState<any[]>([]);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ imported: number; duplicates: number; errors: string[] } | null>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith('.csv')) {
      setError('Only CSV files are supported');
      return;
    }

    setUploadedFile(file);
    setError(null);
    setResult(null);

    // Parse CSV preview
    const reader = new FileReader();
    reader.onload = (event) => {
      const csv = event.target?.result as string;
      const lines = csv.split('\n');
      const preview = lines.slice(0, 6).map(line => line.split(','));
      setPreviewData(preview);
    };
    reader.readAsText(file);
  };

  const handleImport = async () => {
    if (!uploadedFile) return;

    try {
      setImporting(true);
      setError(null);
      setResult(null);

      const formData = new FormData();
      formData.append('file', uploadedFile);

      const wsId = sessionStorage.getItem('workspaceId');
      const res = await apiFetch(`/api/workspaces/${wsId}/import-csv`, {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error?.message || 'Import failed');
      }

      setResult(data.data);
      setUploadedFile(null);
      setPreviewData([]);
    } catch (err) {
      setError((err as Error).message || 'Failed to import transactions');
      console.error(err);
    } finally {
      setImporting(false);
    }
  };

  if (!uploadedFile) {
    return (
      <div className="p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Import Transactions</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Upload CSV files from your bank to import transactions</p>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 p-8">
          <div className="max-w-md mx-auto">
            <label className="cursor-pointer">
              <div className="border-2 border-dashed border-primary-300 rounded-lg p-12 text-center hover:border-primary-500 transition">
                <p className="text-4xl mb-4">📥</p>
                <p className="text-lg font-semibold text-gray-900 dark:text-white">Upload CSV File</p>
                <p className="text-gray-600 text-sm mt-2">Click to select or drag and drop</p>
              </div>
              <input
                type="file"
                accept=".csv"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            {result && (
              <div className="mt-4 p-4 bg-green-50 border border-green-200 rounded-lg text-green-800 text-sm">
                <p className="font-semibold">✓ Import complete</p>
                <p className="mt-1">{result.imported} imported, {result.duplicates} duplicate(s) skipped.</p>
                {result.errors.length > 0 && (
                  <ul className="mt-2 list-disc list-inside text-green-900">
                    {result.errors.slice(0, 5).map((e, i) => (
                      <li key={i}>{e}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {error && (
              <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
                {error}
              </div>
            )}

            <div className="mt-8 p-4 bg-blue-50 border border-blue-200 rounded-lg">
              <p className="font-semibold text-blue-900 mb-3">📋 CSV Format</p>
              <p className="text-sm text-blue-800">Expected columns:</p>
              <ul className="text-sm text-blue-800 mt-2 space-y-1">
                <li>• Date (YYYY-MM-DD)</li>
                <li>• Description</li>
                <li>• Amount</li>
                <li>• Category (optional)</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Import Transactions</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Review and confirm the transactions to import</p>
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-card shadow-card border border-gray-200/80 dark:border-white/10 p-6">
        <h2 className="text-lg font-bold text-gray-900 mb-4">📊 Preview ({previewData.length - 1} rows)</h2>
        
        <div className="overflow-x-auto mb-6">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 dark:bg-white/5 border-b border-gray-200 dark:border-white/10">
              <tr>
                {previewData[0]?.map((header: string, i: number) => (
                  <th key={i} className="px-6 py-3 text-left font-semibold text-gray-700">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-white/10">
              {previewData.slice(1).map((row: string[], i: number) => (
                <tr key={i} className="hover:bg-gray-50">
                  {row.map((cell: string, j: number) => (
                    <td key={j} className="px-6 py-3 text-gray-500 dark:text-gray-400">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex gap-3">
          <button
            onClick={handleImport}
            disabled={importing}
            className="px-6 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50 transition font-medium"
          >
            {importing ? 'Importing...' : '✓ Import Transactions'}
          </button>
          <button
            onClick={() => {
              setUploadedFile(null);
              setPreviewData([]);
            }}
            className="px-6 py-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 transition font-medium"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
