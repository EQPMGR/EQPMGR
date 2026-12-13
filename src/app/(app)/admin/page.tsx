
'use client';

import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { ArrowUpRight, FileInput, BarChart3, ListChecks, AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { StravaWebhookCard } from '@/components/strava-webhook-card';
import { ShopApprovalsCard } from '@/components/shop-approvals-card';

export default function AdminPage() {
    const { user } = useAuth();

    return (
        <Card className="max-w-xl mx-auto">
            <CardHeader>
                <CardTitle>Admin Utilities</CardTitle>
                <CardDescription>Tools to manage the application database and content.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
                 <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                         <div>
                            <CardTitle className="text-base font-semibold">Add New Bike Model</CardTitle>
                            <CardDescription className="text-sm">
                                Manually add a new bike model to the database.
                            </CardDescription>
                        </div>
                        <Button asChild size="sm" variant="outline">
                            <Link href="/add-bike-model">
                                Go to Form <ArrowUpRight className="h-4 w-4 ml-2" />
                            </Link>
                        </Button>
                    </CardHeader>
                </Card>
                 <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                         <div>
                            <CardTitle className="text-base font-semibold">Build Catalog Bikes</CardTitle>
                            <CardDescription className="text-sm">
                                Import bike models into the shared catalog without adding them to your garage.
                            </CardDescription>
                        </div>
                        <Button asChild size="sm" variant="outline">
                            <Link href="/import-text?catalog=1">
                                Import <ArrowUpRight className="h-4 w-4 ml-2" />
                            </Link>
                        </Button>
                    </CardHeader>
                </Card>
                 <ShopApprovalsCard />
                 <StravaWebhookCard />
                 <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                        <div>
                            <CardTitle className="text-base font-semibold">Problems</CardTitle>
                            <CardDescription className="text-sm">
                                Crashes and error messages riders hit, recorded automatically.
                            </CardDescription>
                        </div>
                        <Button asChild size="sm" variant="outline">
                            <Link href="/admin/problems">
                                <AlertTriangle className="h-4 w-4 mr-2" /> View
                            </Link>
                        </Button>
                    </CardHeader>
                </Card>
                 <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                         <div>
                            <CardTitle className="text-base font-semibold">Incomplete Bikes</CardTitle>
                            <CardDescription className="text-sm">
                                Garage bikes missing catalog parts, and catalog bikes with few parts.
                            </CardDescription>
                        </div>
                        <Button asChild size="sm" variant="outline">
                            <Link href="/admin/incomplete-bikes">
                                <ListChecks className="h-4 w-4 mr-2" /> View
                            </Link>
                        </Button>
                    </CardHeader>
                </Card>
                 <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                         <div>
                            <CardTitle className="text-base font-semibold">Field Data</CardTitle>
                            <CardDescription className="text-sm">
                                Learned lifespans, chain stretch reports and ride weather stats.
                            </CardDescription>
                        </div>
                        <Button asChild size="sm" variant="outline">
                            <Link href="/admin/field-data">
                                <BarChart3 className="h-4 w-4 mr-2" /> View
                            </Link>
                        </Button>
                    </CardHeader>
                </Card>
                 <Card>
                    <CardHeader className="flex flex-row items-center justify-between pb-2">
                         <div>
                            <CardTitle className="text-base font-semibold">Import Feedback Analyzer</CardTitle>
                            <CardDescription className="text-sm">
                                Review parsed vs final import feedback and common parser mistakes.
                            </CardDescription>
                        </div>
                        <Button asChild size="sm" variant="outline">
                            <Link href="/admin/import-feedback">
                                <BarChart3 className="h-4 w-4 mr-2" /> Review
                            </Link>
                        </Button>
                    </CardHeader>
                </Card>
            </CardContent>
        </Card>
    );
}
