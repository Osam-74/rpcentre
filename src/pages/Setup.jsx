import React from 'react';

export default function Setup() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="card p-6 max-w-lg">
        <h1 className="h-serif text-2xl mb-2">Almost ready</h1>
        <p className="text-sm text-mute mb-3">
          The app is not connected to its database yet. Add these two environment variables
          (Vercel: Project Settings, Environment Variables), then redeploy:
        </p>
        <pre className="bg-navy-50 rounded-xl p-3 text-xs overflow-x-auto">VITE_SUPABASE_URL{'\n'}VITE_SUPABASE_ANON_KEY</pre>
        <p className="text-sm text-mute mt-3">Also run <b>supabase/schema.sql</b> once in the Supabase SQL Editor. See the README for the full steps.</p>
      </div>
    </div>
  );
}
