"use client";
import { CatalogBikeMatches } from '@/components/catalog-bike-matches';
import { friendlyError } from '@/lib/friendly-error';
import { showSignInToast } from '@/components/sign-in-toast';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Sparkles, Send, AlertTriangle, CheckCircle2, PlusCircle, Link as LinkIcon } from 'lucide-react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';

export default function ImportTextPage() {
    const router = useRouter();
    const { toast } = useToast();
    const { user } = useAuth();

    const [catalogMode, setCatalogMode] = useState(false);
    useEffect(() => { setCatalogMode(new URLSearchParams(window.location.search).get('catalog') === '1'); }, []);
    const [brand, setBrand] = useState('');
    const [model, setModel] = useState('');
    const [year, setYear] = useState('');
    const [textContent, setTextContent] = useState('');
    const [link, setLink] = useState('');
    const [linkProblem, setLinkProblem] = useState<string | null>(null);
    const [source, setSource] = useState<'link' | 'text'>('text');
    const [isExtracting, setIsExtracting] = useState(false);
    const [structuredResult, setStructuredResult] = useState<any | null>(null);
    const [importInfo, setImportInfo] = useState<{ method: 'ai' | 'parser'; fallbackReason: string | null; catalogMode: boolean } | null>(null);

    async function handleExtract(from: 'link' | 'text') {
        if (!user) {
            showSignInToast();
            return;
        }

        setIsExtracting(true);
        setSource(from);
        setLinkProblem(null);

        try {
            const idToken = await user.getIdToken(true);
            const requestBody = {
                ...(from === 'link' ? { url: link.trim() } : { text: textContent }),
                brand: brand || undefined,
                model: model || undefined,
                year: year ? Number(year) : undefined,
            };
            const resp = await fetch('/api/bike-import', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
                body: JSON.stringify(requestBody),
            });
            if (!resp.ok) {
                const err = await resp.json().catch(() => ({}));
                // A link we can't read isn't an app failure: say so beside the link box.
                if (err.code === 'bad_link' || err.code === 'link_unreadable') {
                    setLinkProblem(err.error);
                    return;
                }
                throw new Error(err.error || 'Failed to extract text');
            }

            const responseBody = await resp.json();
            setStructuredResult(responseBody.result || null);
            setImportInfo({ method: responseBody.method, fallbackReason: responseBody.fallbackReason, catalogMode });
        } catch (error: any) {
            console.error('Import extract error:', error);
            toast({ variant: 'destructive', title: 'Import failed', description: friendlyError(error, 'Couldn\'t read that text. Please try again.'), errorDetail: error });
        } finally {
            setIsExtracting(false);
        }
    }

    const handleContinueToForm = () => {
        if (structuredResult) {
            try {
                const dataToStore = {
                    rawText: source === 'link' ? `Read from ${link.trim()}` : textContent,
                    aiOutput: structuredResult,
                };
                sessionStorage.setItem('importedBikeData', JSON.stringify(dataToStore));
                router.push(`/add-bike-model${window.location.search.includes('catalog=1') ? '?catalog=1' : ''}`);
            } catch (error) {
                console.error('Failed to save data to sessionStorage:', error);
                toast({ variant: 'destructive', title: "Couldn't open the form", description: 'Please try again.' });
            }
        }
    };

    return (
        <Card className="max-w-4xl mx-auto">
            <CardHeader>
                <CardTitle>Add your bike from its spec list</CardTitle>
                <CardDescription>
                    The quickest way to add a bike that isn&apos;t in our list. We read the parts for you.
                </CardDescription>
                <ol className="list-decimal space-y-1 pl-5 pt-2 text-sm text-muted-foreground">
                    <li>Open your bike&apos;s page on the maker&apos;s website (search for the brand, model and year).</li>
                    <li>Copy the page&apos;s link, paste it below and press <strong>Read this page</strong>.</li>
                    <li>Check what we found, then press <strong>Review and save</strong>.</li>
                </ol>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="space-y-2">
                    <div className="grid gap-4 md:grid-cols-3">
                        <div className="space-y-2">
                            <Label htmlFor="brand">Brand</Label>
                            <Input
                                id="brand"
                                placeholder="e.g. Norco"
                                value={brand}
                                onChange={(e) => setBrand(e.target.value)}
                                disabled={isExtracting}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="model">Model</Label>
                            <Input
                                id="model"
                                placeholder="e.g. Threshold Cross"
                                value={model}
                                onChange={(e) => setModel(e.target.value)}
                                disabled={isExtracting}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="year">Year</Label>
                            <Input
                                id="year"
                                type="number"
                                placeholder="e.g. 2024"
                                value={year}
                                onChange={(e) => setYear(e.target.value)}
                                disabled={isExtracting}
                            />
                        </div>
                    </div>
                    <p className="text-sm text-muted-foreground">
                        Optional. Fill these in if the page doesn&apos;t say the brand, model or year.
                    </p>
                    {!structuredResult && <CatalogBikeMatches brand={brand} model={model} modelYear={year} catalogMode={catalogMode} />}
                    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (link.trim() && !isExtracting) handleExtract('link'); }}>
                        <Label htmlFor="link">Link to your bike&apos;s page</Label>
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <Input
                                id="link"
                                inputMode="url"
                                autoCapitalize="none"
                                autoCorrect="off"
                                placeholder="e.g. https://www.norco.com/bikes/..."
                                value={link}
                                onChange={(e) => { setLink(e.target.value); setLinkProblem(null); }}
                                disabled={isExtracting}
                            />
                            <Button type="submit" disabled={!link.trim() || isExtracting} className="shrink-0">
                                {isExtracting && source === 'link' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LinkIcon className="mr-2 h-4 w-4" />}
                                Read this page
                            </Button>
                        </div>
                        {linkProblem && (
                            <p role="alert" className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm">{linkProblem}</p>
                        )}
                    </form>
                    <div className="pt-4">
                        <Label htmlFor="textContent">Or paste the spec list</Label>
                        <p className="text-sm text-muted-foreground">
                            If the link doesn&apos;t work, find the <strong>Specifications</strong> section on the page, copy the whole list of parts and paste it here.
                        </p>
                    </div>
                    <div className="flex flex-col gap-2">
                        <Textarea
                            id="textContent"
                            placeholder={"Paste the spec list here. For example:\nFrame: Flyway Carbon\nFork: RockShox Rudy Ultimate XPLR\nRear Derailleur: SRAM Rival XPLR AXS\n..."}
                            value={textContent}
                            onChange={(e) => setTextContent(e.target.value)}
                            disabled={isExtracting}
                            rows={8}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                            <Button variant="outline" onClick={() => handleExtract('text')} disabled={!textContent.trim() || isExtracting} className="self-start">
                                {isExtracting && source === 'text' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                                <span className="ml-2">{structuredResult && source === 'text' ? 'Read it again' : 'Read parts list'}</span>
                            </Button>
                        </div>
                        <p className="text-sm text-muted-foreground max-w-2xl">
                            Reading takes up to a minute. You&apos;ll be able to check and fix every part before anything is saved.
                        </p>
                    </div>
                </div>

                {structuredResult && importInfo && (
                    <>
                        <ImportReview result={structuredResult} info={importInfo} />
                        <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                            <p className="text-sm text-muted-foreground">Next: check the parts on the form, fix anything wrong, and save.</p>
                            <Button onClick={handleContinueToForm} className="self-start sm:self-auto">
                                <Send className="mr-2 h-4 w-4" />
                                Review and save
                            </Button>
                        </div>
                    </>
                )}

                {isExtracting && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <p>Reading the parts list…</p>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}

const CONFIDENCE_STYLE: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
    high: 'secondary', medium: 'outline', low: 'destructive',
};

/** What was read from the page, before it goes into the form. */
function ImportReview({ result, info }: { result: any; info: { method: 'ai' | 'parser'; fallbackReason: string | null; catalogMode: boolean } }) {
    const parts: any[] = result.components || [];
    const matched = parts.filter((p) => p.catalogMatch).length;
    const uncertain = parts.filter((p) => p.confidence === 'low' || p.confidence === 'medium').length;

    return (
        <div className="space-y-4 border-t pt-4">
            <CatalogBikeMatches brand={result.brand} model={result.model} modelYear={result.modelYear} catalogMode={info.catalogMode} />
            {info.method === 'parser' && (
                <div className="rounded-md border p-3 text-sm text-muted-foreground">
                    <AlertTriangle className="mr-1 inline h-4 w-4" />
                    Read with our simpler reader{info.fallbackReason ? ` (${info.fallbackReason})` : ''}. It may miss parts, so check every section on the next page.
                </div>
            )}
            <div>
                <p className="font-medium">
                    {[result.brand, result.model, result.modelYear].filter(Boolean).join(' ') || 'Unnamed bike'}
                    {result.type ? <span className="text-muted-foreground"> · {result.type}</span> : null}
                    {result.isEbike ? <span className="text-muted-foreground"> · e-bike</span> : null}
                </p>
                <p className="text-sm text-muted-foreground">
                    {parts.length} parts found · {matched} already in the parts catalog · {parts.length - matched} new
                    {uncertain > 0 ? ` · ${uncertain} to double-check` : ''}
                </p>
            </div>
            {parts.length < 10 && (
                <div className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
                    Only {parts.length} {parts.length === 1 ? 'part' : 'parts'} found. Most bikes list 20 or more. Is the whole spec list there?
                    If not, copy the list from the maker&apos;s page, paste it in the spec list box above and read it again.
                </div>
            )}
            {result.warnings?.length > 0 && (
                <ul className="list-disc pl-5 text-sm text-muted-foreground">
                    {result.warnings.map((w: string, i: number) => <li key={i}>{w}</li>)}
                </ul>
            )}
            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr className="border-b text-left text-muted-foreground">
                            <th className="py-2 pr-3 font-medium">Part</th>
                            <th className="py-2 pr-3 font-medium">Brand / series / model</th>
                            <th className="py-2 pr-3 font-medium">Details</th>
                            <th className="py-2 pr-3 font-medium">Catalog</th>
                            <th className="py-2 font-medium">Read</th>
                        </tr>
                    </thead>
                    <tbody>
                        {parts.map((p, i) => (
                            <tr key={i} className="border-b last:border-0 align-top" title={p.sourceText ? `From the page: ${p.sourceText}` : undefined}>
                                <td className="py-2 pr-3 font-medium">{p.name}</td>
                                <td className="py-2 pr-3">{[p.brand, p.series, p.model].filter(Boolean).join(' · ') || '–'}</td>
                                <td className="py-2 pr-3 text-muted-foreground">{p.size || '–'}</td>
                                <td className="py-2 pr-3">
                                    {p.catalogMatch
                                        ? <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-4 w-4 text-green-600" /> {p.catalogMatch.kind === 'exact' ? 'In catalog' : 'Likely match'}</span>
                                        : <span className="inline-flex items-center gap-1 text-muted-foreground"><PlusCircle className="h-4 w-4" /> New</span>}
                                </td>
                                <td className="py-2">{p.confidence ? <Badge variant={CONFIDENCE_STYLE[p.confidence] ?? 'outline'}>{p.confidence === 'high' ? 'Clear' : p.confidence === 'medium' ? 'Check' : 'Unsure'}</Badge> : null}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <p className="text-xs text-muted-foreground">Hover a row to see the line it was read from. You can fix anything in the next step.</p>
        </div>
    );
}
